// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const INITIAL_TOKEN = "initial-token-123";
const launcherMock = {
  getApiToken: vi.fn(async () => INITIAL_TOKEN as string | null),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("frontend local API token handling", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    launcherMock.getApiToken.mockReset();
    launcherMock.getApiToken.mockResolvedValue(INITIAL_TOKEN);
    Object.defineProperty(window, "launcher", { value: launcherMock, configurable: true });
    fetchMock = vi.fn(async () => jsonResponse({ success: true, data: { ok: true } }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window as unknown as Record<string, unknown>, "launcher");
    void originalFetch;
  });

  it("sends x-launcher-token from the Electron bridge on REST requests", async () => {
    const { http, API_TOKEN_HEADER } = await import("../src/api/http");
    await expect(http.get("/api/v1/x")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toBe("/api/v1/x");
    const headers = new Headers(init.headers);
    expect(headers.get(API_TOKEN_HEADER)).toBe(INITIAL_TOKEN);
    expect(API_TOKEN_HEADER).toBe("x-launcher-token");
    expect(headers.get("Content-Type")).toBeNull();
  });

  it("sends the token plus JSON content type on POST bodies", async () => {
    const { http } = await import("../src/api/http");
    await http.post("/api/v1/x", { a: 1 });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("x-launcher-token")).toBe(INITIAL_TOKEN);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ a: 1 }));
  });

  it("works without the Electron bridge (Vite dev proxy injects the token)", async () => {
    Reflect.deleteProperty(window as unknown as Record<string, unknown>, "launcher");
    const { http, resolveApiToken } = await import("../src/api/http");
    expect(await resolveApiToken()).toBeNull();
    await http.get("/api/v1/x");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get("x-launcher-token")).toBeNull();
    expect(launcherMock.getApiToken).not.toHaveBeenCalled();
  });

  it("treats a throwing or null token lookup as no token", async () => {
    launcherMock.getApiToken.mockResolvedValueOnce(null);
    const { resolveApiToken } = await import("../src/api/http");
    expect(await resolveApiToken()).toBeNull();

    launcherMock.getApiToken.mockRejectedValueOnce(new Error("ipc failed"));
    expect(await resolveApiToken()).toBeNull();
  });

  it("maps a 401 API envelope to ApiError with the UNAUTHORIZED code", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ success: false, error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" } }, 401),
    );
    const { http, ApiError } = await import("../src/api/http");
    await expect(http.get("/api/v1/x")).rejects.toMatchObject({
      name: "ApiError",
      code: "UNAUTHORIZED",
      httpStatus: 401,
    });
    const err = await http.get("/api/v1/x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
  });

  it("refreshes the token once after a 401 (backend regenerated its token file)", async () => {
    launcherMock.getApiToken.mockResolvedValueOnce("stale-token");
    launcherMock.getApiToken.mockResolvedValue("fresh-token");
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" } }, 401),
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { ok: true } }));
    const { http } = await import("../src/api/http");
    await expect(http.get("/api/v1/x")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstHeaders = new Headers((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers);
    const secondHeaders = new Headers((fetchMock.mock.calls[1] as [string, RequestInit])[1].headers);
    expect(firstHeaders.get("x-launcher-token")).toBe("stale-token");
    expect(secondHeaders.get("x-launcher-token")).toBe("fresh-token");
  });

  it("stops after one retry when the token stays invalid", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ success: false, error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" } }, 401),
    );
    const { http } = await import("../src/api/http");
    await expect(http.get("/api/v1/x")).rejects.toMatchObject({ code: "UNAUTHORIZED", httpStatus: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("prefixes the token to the WebSocket URL for direct connections", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "http://127.0.0.1:8787");
    const created: { url: string; search: Record<string, string> }[] = [];
    class FakeWebSocket {
      readyState = 0;
      static OPEN = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(url: string) {
        const parsed = new URL(url);
        created.push({ url, search: Object.fromEntries(parsed.searchParams.entries()) });
      }
      send(): void {}
      close(): void {}
    }
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const { wsClient } = await import("../src/ws/wsClient");
    wsClient.connect();
    await vi.waitFor(() => expect(created.length).toBe(1));
    expect(created[0]!.url.startsWith("ws://")).toBe(true);
    expect(created[0]!.url).toContain("/ws?token=" + INITIAL_TOKEN);
    wsClient.disconnect();
    vi.unstubAllEnvs();
  });

  it("still connects without a token when the bridge has none (relies on 401 retry)", async () => {
    launcherMock.getApiToken.mockResolvedValue(null);
    const urls: string[] = [];
    class FakeWebSocket {
      readyState = 0;
      static OPEN = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(url: string) {
        urls.push(url);
      }
      send(): void {}
      close(): void {}
    }
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const { wsClient } = await import("../src/ws/wsClient");
    wsClient.connect();
    await vi.waitFor(() => expect(urls.length).toBe(1));
    expect(urls[0]).not.toContain("token=");
    wsClient.disconnect();
  });
});
