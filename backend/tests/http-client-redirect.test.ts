import http from "node:http";
import type { Socket } from "node:net";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { HttpClient } from "../src/infrastructure/http/http-client.js";
import { makeConfig } from "./helpers.js";

const servers: http.Server[] = [];
const sockets = new Set<Socket>();

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

function makeHttpClient(): HttpClient {
  const config = makeConfig();
  config.env = { ...config.env, HTTP_TIMEOUT_MS: 5000 };
  return new HttpClient(config);
}

async function startServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<string> {
  const server = http.createServer((req, res) => {
    res.setHeader("connection", "close");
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
  return `http://127.0.0.1:${address.port}`;
}

describe("HttpClient redirect header safety", () => {
  it("strips credentials when a redirect changes origin", async () => {
    let forwarded: http.IncomingHttpHeaders = {};
    const target = await startServer((req, res) => {
      forwarded = req.headers;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    const origin = await startServer((_req, res) => {
      res.writeHead(302, { location: `${target}/result` });
      res.end();
    });

    const client = makeHttpClient();
    await expect(client.getJson(`${origin}/start`, {
      retries: 0,
      headers: { authorization: "Bearer secret", "x-api-key": "key", "x-safe": "keep" },
    })).resolves.toEqual({ ok: true });

    expect(forwarded.authorization).toBeUndefined();
    expect(forwarded["x-api-key"]).toBeUndefined();
    expect(forwarded["x-safe"]).toBe("keep");
  });

  it("preserves headers for same-origin redirects", async () => {
    let receivedAuthorization: string | undefined;
    const base = await startServer((req, res) => {
      if (req.url === "/start") {
        res.writeHead(302, { location: "/result" });
        res.end();
        return;
      }
      receivedAuthorization = req.headers.authorization;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });

    const client = makeHttpClient();
    await client.getJson(`${base}/start`, { retries: 0, headers: { authorization: "Bearer same" } });
    expect(receivedAuthorization).toBe("Bearer same");
  });
});
