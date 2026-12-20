import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import WebSocket from "ws";
import { buildApp } from "../src/app.js";
import type { AppContainer } from "../src/container.js";
import type { AppConfig } from "../src/config/env.js";
import {
  API_TOKEN_FILENAME,
  API_TOKEN_HEADER,
  extractApiToken,
  loadOrCreateApiToken,
  resolveApiTokenFile,
  sanitizeUrlForLog,
  verifyApiToken,
} from "../src/services/api-token.js";
import { makeConfig } from "./helpers.js";

const ALLOWED_ORIGIN = "http://127.0.0.1:5173";

interface CapturedLog {
  level: string;
  args: unknown[];
}

/** Silent logger that records everything so tests can assert secrets never leak. */
function makeCapturingLogger(records: CapturedLog[]) {
  const push = (level: string) => (...args: unknown[]) => {
    records.push({ level, args });
  };
  const logger = {
    level: "silent",
    fatal: push("fatal"),
    error: push("error"),
    warn: push("warn"),
    info: push("info"),
    debug: push("debug"),
    trace: push("trace"),
    silent: () => undefined,
    child: () => logger,
  };
  return logger;
}

function makeTestConfig(tmpDir: string, envOverrides: Record<string, string | undefined> = {}): AppConfig {
  return makeConfig({
    rootDir: tmpDir,
    dataDir: path.join(tmpDir, "data"),
    env: {
      CORS_ORIGINS: "http://127.0.0.1:5173,http://localhost:5173",
      LAUNCHER_VERSION: "test",
      ...envOverrides,
    } as unknown as AppConfig["env"],
  });
}

async function makeTestApp(tmpDir: string, options: { env?: Record<string, string | undefined> } = {}) {
  const records: CapturedLog[] = [];
  const config = makeTestConfig(tmpDir, options.env);
  const register = vi.fn();
  const fakeContainer = {
    config,
    logger: makeCapturingLogger(records),
    ws: { clientCount: 0, register },
    downloadManager: { stats: () => ({}), shutdown: vi.fn() },
    processes: { shutdownAll: vi.fn() },
    db: { client: { $queryRaw: vi.fn(async () => []) }, disconnect: vi.fn(async () => undefined) },
  } as unknown as AppContainer;
  const app = await buildApp(fakeContainer);
  return { app, config, records, register };
}

describe("api-token service", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-api-token-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("generates a 32-byte hex token persisted at <dataDir>/.api-token", () => {
    const config = makeTestConfig(tmpDir);
    const info = loadOrCreateApiToken(config);
    const expectedPath = path.join(config.dataDir, API_TOKEN_FILENAME);
    expect(info).toMatchObject({ source: "file", filePath: expectedPath, created: true });
    expect(info.token).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.readFileSync(expectedPath, "utf8")).toBe(info.token);

    // A second load returns the persisted token instead of rotating it.
    const again = loadOrCreateApiToken(config);
    expect(again).toMatchObject({ source: "file", token: info.token, created: false });
  });

  it("prefers LAUNCHER_API_TOKEN over the token file without creating one", () => {
    const config = makeTestConfig(tmpDir, { LAUNCHER_API_TOKEN: "env-token-value" });
    const info = loadOrCreateApiToken(config);
    expect(info).toMatchObject({ source: "env", token: "env-token-value", created: false });
    expect(fs.existsSync(path.join(config.dataDir, API_TOKEN_FILENAME))).toBe(false);
  });

  it("honours LAUNCHER_API_TOKEN_FILE relative to the backend root", () => {
    const config = makeTestConfig(tmpDir, { LAUNCHER_API_TOKEN_FILE: "custom/token.txt" });
    expect(resolveApiTokenFile(config)).toBe(path.join(tmpDir, "custom", "token.txt"));
    const info = loadOrCreateApiToken(config);
    expect(fs.readFileSync(path.join(tmpDir, "custom", "token.txt"), "utf8")).toBe(info.token);
  });

  it("verifies tokens with exact equality", () => {
    expect(verifyApiToken("abc123", "abc123")).toBe(true);
    expect(verifyApiToken("abc123", "abc124")).toBe(false);
    expect(verifyApiToken("abc123", "abc12")).toBe(false);
    expect(verifyApiToken("abc123", null)).toBe(false);
    expect(verifyApiToken("", "")).toBe(false);
  });

  it("extracts tokens from headers and only from the query string when allowed", () => {
    expect(extractApiToken({ [API_TOKEN_HEADER]: "h1" })).toBe("h1");
    expect(extractApiToken({ authorization: "Bearer h2" })).toBe("h2");
    expect(extractApiToken({ authorization: "bearer   h3  " })).toBe("h3");
    expect(extractApiToken({ authorization: "Basic h4" })).toBeNull();
    expect(extractApiToken({}, "/ws?token=q1", true)).toBe("q1");
    expect(extractApiToken({}, "/ws?token=q1", false)).toBeNull();
    // Header wins over query.
    expect(extractApiToken({ [API_TOKEN_HEADER]: "h1" }, "/ws?token=q1", true)).toBe("h1");
  });

  it("redacts the token query parameter for logging", () => {
    expect(sanitizeUrlForLog("/ws?token=secret123&foo=1")).toBe("/ws?token=%5BREDACTED%5D&foo=1");
    expect(sanitizeUrlForLog("/ws?foo=1&TOKEN=secret")).toBe("/ws?foo=1&TOKEN=%5BREDACTED%5D");
    expect(sanitizeUrlForLog("/api/v1/health?token=secret")).not.toContain("secret");
  });
});

describe("local API authentication", () => {
  let tmpDir: string;
  let app: FastifyInstance | null = null;
  let token: string;
  let records: CapturedLog[];
  const extraApps: FastifyInstance[] = [];

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-api-auth-"));
    const built = await makeTestApp(tmpDir);
    app = built.app;
    records = built.records;
    token = fs.readFileSync(path.join(built.config.dataDir, API_TOKEN_FILENAME), "utf8").trim();
  });

  afterEach(async () => {
    await app?.close();
    app = null;
    for (const extra of extraApps.splice(0)) await extra.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("allows GET /api/v1/health without a token", async () => {
    const res = await app!.inject({ method: "GET", url: "/api/v1/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ success: true, data: { status: "ok" } });
  });

  it("rejects protected /api routes without a token using the error envelope", async () => {
    for (const url of ["/api/v1/settings", "/api/v1/instances", "/api/v1/does-not-exist"]) {
      const res = await app!.inject({ method: "GET", url });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({
        success: false,
        error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" },
      });
    }
    const post = await app!.inject({ method: "POST", url: "/api/v1/settings", payload: {} });
    expect(post.statusCode).toBe(401);
  });

  it("rejects a wrong token from either header", async () => {
    const bearer = await app!.inject({
      method: "GET",
      url: "/api/v1/settings",
      headers: { authorization: "Bearer wrong-token" },
    });
    expect(bearer.statusCode).toBe(401);

    const header = await app!.inject({
      method: "GET",
      url: "/api/v1/settings",
      headers: { [API_TOKEN_HEADER]: "wrong-token" },
    });
    expect(header.statusCode).toBe(401);
  });

  it("accepts the correct token via Authorization: Bearer and x-launcher-token", async () => {
    // Unknown route: reaching the 404 handler proves the auth hook passed.
    const viaHeader = await app!.inject({
      method: "GET",
      url: "/api/v1/does-not-exist",
      headers: { [API_TOKEN_HEADER]: token },
    });
    expect(viaHeader.statusCode).toBe(404);
    expect(viaHeader.json()).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });

    const viaBearer = await app!.inject({
      method: "GET",
      url: "/api/v1/does-not-exist",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(viaBearer.statusCode).toBe(404);
  });

  it("does not accept a query-string token on REST routes", async () => {
    const res = await app!.inject({ method: "GET", url: `/api/v1/settings?token=${token}` });
    expect(res.statusCode).toBe(401);
  });

  it("does not let percent-encoded paths bypass authentication", async () => {
    for (const url of ["/%61pi/v1/settings", "/api/v1/%73ettings", "/%61pi/v1/%64oes-not-exist"]) {
      const res = await app!.inject({ method: "GET", url });
      expect(res.statusCode).toBe(401);
    }
    const withToken = await app!.inject({
      method: "GET",
      url: "/%61pi/v1/does-not-exist",
      headers: { [API_TOKEN_HEADER]: token },
    });
    expect(withToken.statusCode).toBe(404);
  });

  it("never logs the token value, even when it appears in a rejected query string", async () => {
    await app!.inject({ method: "GET", url: `/api/v1/settings?token=${token}` });
    await app!.inject({ method: "GET", url: "/ws?token=some-secret", headers: { origin: ALLOWED_ORIGIN } });
    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain("some-secret");
    expect(serialized).toContain("%5BREDACTED%5D");
  });

  it("answers CORS preflight OPTIONS without a token for allowed origins", async () => {
    const res = await app!.inject({
      method: "OPTIONS",
      url: "/api/v1/settings",
      headers: {
        origin: ALLOWED_ORIGIN,
        "access-control-request-method": "GET",
        "access-control-request-headers": `authorization,${API_TOKEN_HEADER}`,
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(String(res.headers["access-control-allow-headers"]).toLowerCase()).toContain(API_TOKEN_HEADER);
    expect(res.headers["access-control-allow-headers"]).toContain("Authorization");
  });

  it("does not allow 'null' (file://) or unknown origins by default", async () => {
    const nullOrigin = await app!.inject({
      method: "OPTIONS",
      url: "/api/v1/settings",
      headers: {
        origin: "null",
        "access-control-request-method": "GET",
        "access-control-request-headers": API_TOKEN_HEADER,
      },
    });
    expect(nullOrigin.statusCode).not.toBe(204);
    expect(nullOrigin.headers["access-control-allow-origin"]).toBeUndefined();

    const evil = await app!.inject({
      method: "GET",
      url: "/api/v1/health",
      headers: { origin: "https://evil.example" },
    });
    expect(evil.statusCode).toBe(200);
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();

    // Even a valid token does not make a null-origin preflight succeed.
    const nullOriginWithToken = await app!.inject({
      method: "OPTIONS",
      url: "/api/v1/instances",
      headers: {
        origin: "null",
        "access-control-request-method": "GET",
        "access-control-request-headers": API_TOKEN_HEADER,
        [API_TOKEN_HEADER]: token,
      },
    });
    expect(nullOriginWithToken.statusCode).not.toBe(204);
    expect(nullOriginWithToken.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("reflects the allow-listed Origin and accepts Origin-less non-browser requests", async () => {
    const withOrigin = await app!.inject({
      method: "GET",
      url: "/api/v1/health",
      headers: { origin: ALLOWED_ORIGIN },
    });
    expect(withOrigin.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);

    const anonymous = await app!.inject({ method: "GET", url: "/api/v1/health" });
    expect(anonymous.statusCode).toBe(200);
    expect(anonymous.headers["access-control-allow-origin"]).toBeUndefined();

    const curlLike = await app!.inject({
      method: "GET",
      url: "/api/v1/does-not-exist",
      headers: { [API_TOKEN_HEADER]: token },
    });
    expect(curlLike.statusCode).toBe(404);
  });
});

describe("local API authentication via env override", () => {
  let tmpDir: string;
  let app: FastifyInstance | null = null;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-api-env-"));
  });

  afterEach(async () => {
    await app?.close();
    app = null;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("uses LAUNCHER_API_TOKEN from config and rejects the generated file token", async () => {
    const built = await makeTestApp(tmpDir, { env: { LAUNCHER_API_TOKEN: "override-token" } });
    app = built.app;
    expect(fs.existsSync(path.join(built.config.dataDir, API_TOKEN_FILENAME))).toBe(false);
    const rejected = await app.inject({ method: "GET", url: "/api/v1/settings" });
    expect(rejected.statusCode).toBe(401);
    const accepted = await app.inject({
      method: "GET",
      url: "/api/v1/does-not-exist",
      headers: { [API_TOKEN_HEADER]: "override-token" },
    });
    expect(accepted.statusCode).toBe(404);
  });
});

describe("WebSocket handshake authentication", () => {
  let tmpDir: string;
  let app: FastifyInstance;
  let token: string;
  let wsBase: string;
  let records: CapturedLog[];

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-ws-auth-"));
    const built = await makeTestApp(tmpDir);
    app = built.app;
    records = built.records;
    token = fs.readFileSync(path.join(built.config.dataDir, API_TOKEN_FILENAME), "utf8").trim();
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    wsBase = address.replace(/^http/, "ws");
  });

  afterEach(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function expectRejected(url: string, headers?: Record<string, string>): Promise<number> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers });
      ws.on("open", () => {
        ws.close();
        reject(new Error("handshake unexpectedly succeeded"));
      });
      ws.on("unexpected-response", (_req, res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      ws.on("error", () => {
        /* expected after rejection */
      });
    });
  }

  function expectConnected(url: string, headers?: Record<string, string>): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers });
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error("timed out waiting for ws open"));
      }, 5000);
      ws.on("open", () => {
        clearTimeout(timer);
        ws.close();
        resolve();
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  it("rejects the upgrade with 401 when no token is supplied", async () => {
    expect(await expectRejected(`${wsBase}/ws`)).toBe(401);
  });

  it("rejects the upgrade with 401 for a wrong token", async () => {
    expect(await expectRejected(`${wsBase}/ws?token=wrong`)).toBe(401);
    expect(await expectRejected(`${wsBase}/ws`, { [API_TOKEN_HEADER]: "wrong" })).toBe(401);
  });

  it("accepts the upgrade with ?token= or the x-launcher-token header", async () => {
    await expectConnected(`${wsBase}/ws?token=${token}`);
    await expectConnected(`${wsBase}/ws`, { [API_TOKEN_HEADER]: token });
  });

  it("redacts the query token from the rejection log", async () => {
    await expectRejected(`${wsBase}/ws?token=wrong-secret`);
    const serialized = JSON.stringify(records);
    expect(serialized).not.toContain("wrong-secret");
    expect(serialized).toContain("%5BREDACTED%5D");
  });
});
