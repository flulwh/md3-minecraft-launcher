import http from "node:http";
import type { Socket } from "node:net";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import {
  HttpClient,
  MAX_JSON_BYTES,
  ResponseTooLargeError,
} from "../src/infrastructure/http/http-client.js";
import { makeConfig } from "./helpers.js";

const servers: http.Server[] = [];
const sockets = new Set<Socket>();
let serverRequests: string[] = [];

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

function makeHttpClient(maxJsonBytes?: number): HttpClient {
  const config = makeConfig();
  config.env = { ...config.env, HTTP_TIMEOUT_MS: 5000 };
  return maxJsonBytes === undefined
    ? new HttpClient(config)
    : new HttpClient(config, { maxJsonBytes });
}

async function startServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ baseUrl: string }> {
  const server = http.createServer((req, res) => {
    serverRequests.push(req.url ?? "");
    handler(req, res);
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server has no TCP address");
  return { baseUrl: `http://127.0.0.1:${address.port}` };
}

/** Resolves when the server-side response is closed/aborted. */
function responseClosed(res: http.ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    if (res.destroyed || res.closed) {
      resolve();
      return;
    }
    const timer = setTimeout(() => resolve(), 3000);
    res.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

describe("HttpClient.getJson response size limit", () => {
  it("parses a normal JSON response", async () => {
    serverRequests = [];
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, name: "minecraft" }));
    });
    const client = makeHttpClient();
    await expect(client.getJson<{ ok: boolean; name: string }>(`${baseUrl}/ok`)).resolves.toEqual({
      ok: true,
      name: "minecraft",
    });
    expect(serverRequests).toEqual(["/ok"]);
  });

  it("rejects early from content-length over the cap without reading the body or retrying", async () => {
    serverRequests = [];
    let closed: Promise<void> | undefined;
    const { baseUrl } = await startServer((_req, res) => {
      closed = responseClosed(res);
      // Claim a body far above the default 50 MiB cap, then drip slowly.
      res.writeHead(200, {
        "content-type": "application/json",
        "content-length": String(MAX_JSON_BYTES + 4096),
      });
      res.write("[");
    });
    const client = makeHttpClient();
    const started = Date.now();
    await expect(client.getJson(`${baseUrl}/big-cl`, { retries: 2 })).rejects.toBeInstanceOf(
      ResponseTooLargeError,
    );
    expect(Date.now() - started).toBeLessThan(2000);
    // Deterministic oversize: a single request, no retries, no second GET.
    expect(serverRequests).toEqual(["/big-cl"]);
    await closed;
  });

  it("rejects a chunked response without content-length while streaming past the cap", async () => {
    serverRequests = [];
    let closed: Promise<void> | undefined;
    const { baseUrl } = await startServer((_req, res) => {
      closed = responseClosed(res);
      res.writeHead(200, { "content-type": "application/json" });
      res.write("[");
      const chunk = Buffer.alloc(16 * 1024, 0x20);
      let sent = 0;
      const timer = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          clearInterval(timer);
          return;
        }
        if (sent >= 2 * 1024 * 1024) {
          clearInterval(timer);
          res.end("]");
          return;
        }
        sent += chunk.length;
        res.write(chunk);
      }, 1);
      res.on("close", () => clearInterval(timer));
    });
    const cap = 64 * 1024;
    const client = makeHttpClient(cap);
    const error = await client.getJson(`${baseUrl}/chunked`, { retries: 2 }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ResponseTooLargeError);
    const tooLarge = error as ResponseTooLargeError;
    expect(tooLarge.limitBytes).toBe(cap);
    // Stops on the first chunk that crosses the cap, not after buffering 2 MiB.
    expect(tooLarge.observedBytes).toBeGreaterThan(cap);
    expect(tooLarge.observedBytes).toBeLessThan(cap + 16 * 1024 + 1024);
    expect(serverRequests).toEqual(["/chunked"]);
    await closed;
  });

  it("follows redirects and enforces the cap on the final response", async () => {
    serverRequests = [];
    const { baseUrl } = await startServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { location: "/chunked-big" });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.write("[");
      const chunk = Buffer.alloc(16 * 1024, 0x20);
      let sent = 0;
      const timer = setInterval(() => {
        if (res.destroyed || res.writableEnded) {
          clearInterval(timer);
          return;
        }
        sent += chunk.length;
        res.write(chunk);
      }, 1);
      res.on("close", () => clearInterval(timer));
    });
    const client = makeHttpClient(32 * 1024);
    await expect(client.getJson(`${baseUrl}/redirect`, { retries: 0 })).rejects.toBeInstanceOf(
      ResponseTooLargeError,
    );
    expect(serverRequests).toEqual(["/redirect", "/chunked-big"]);
  });

  it("keeps the client usable after an oversized response is aborted", async () => {
    serverRequests = [];
    const { baseUrl } = await startServer((req, res) => {
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "application/json" });
        res.write("[");
        const chunk = Buffer.alloc(16 * 1024, 0x20);
        const timer = setInterval(() => {
          if (res.destroyed || res.writableEnded) {
            clearInterval(timer);
            return;
          }
          res.write(chunk);
        }, 1);
        res.on("close", () => clearInterval(timer));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const client = makeHttpClient(16 * 1024);
    await expect(client.getJson(`${baseUrl}/big`, { retries: 0 })).rejects.toBeInstanceOf(
      ResponseTooLargeError,
    );
    await expect(client.getJson<{ ok: boolean }>(`${baseUrl}/small`)).resolves.toEqual({ ok: true });
    expect(serverRequests).toEqual(["/big", "/small"]);
  });

  it("applies the same cap to postJson bodies (content-length pre-check)", async () => {
    serverRequests = [];
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, {
        "content-type": "application/json",
        "content-length": String(MAX_JSON_BYTES + 1),
      });
      res.write("{");
    });
    const client = makeHttpClient();
    await expect(client.postJson(`${baseUrl}/post`, { a: 1 })).rejects.toBeInstanceOf(
      ResponseTooLargeError,
    );
    expect(serverRequests).toEqual(["/post"]);
  });
});
