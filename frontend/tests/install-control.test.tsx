// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@solidjs/testing-library";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import type { JSX } from "solid-js";
import { instancesApi } from "../src/api/instancesApi";
import { ApiError } from "../src/api/http";
import { useInstallControl } from "../src/hooks/queries";
import { installStore } from "../src/stores/installStore";
import { toastStore } from "../src/stores/toastStore";
import type { InstallControlResponse } from "../src/api/instancesApi";
import type { InstallationSnapshot, InstallPhase } from "../src/api/types";

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

function snapshot(phase: InstallPhase, instanceId = "inst"): InstallationSnapshot {
  return {
    instanceId,
    phase,
    instanceStatus: "INSTALLING",
    progressPct: 40,
    downloadedBytes: 1024,
    totalBytes: 2048,
    speedBps: 0,
    etaSec: null,
    tasksDone: 2,
    tasksTotal: 5,
    updatedAt: 1,
  };
}

interface FetchCall { url: string; method: string }

function stubFetch(handler: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: FetchCall = { url: String(input), method: init?.method ?? "GET" };
    calls.push(call);
    return handler(call);
  });
  vi.stubGlobal("fetch", mock);
  return { mock, calls };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("install control API", () => {
  it("posts to the control endpoints and resolves the applied payload", async () => {
    const { calls } = stubFetch(() =>
      jsonResponse({ success: true, data: { applied: true, paused: true, phase: "DOWNLOADING", idempotent: true } }),
    );
    const paused: InstallControlResponse = await instancesApi.installPause("inst");
    expect(paused).toMatchObject({ applied: true, paused: true, phase: "DOWNLOADING", idempotent: true });
    await instancesApi.installResume("inst");
    await instancesApi.installCancel("inst");
    expect(calls).toEqual([
      { url: expect.stringMatching(/\/api\/v1\/instances\/inst\/install\/pause$/), method: "POST" },
      { url: expect.stringMatching(/\/api\/v1\/instances\/inst\/install\/resume$/), method: "POST" },
      { url: expect.stringMatching(/\/api\/v1\/instances\/inst\/install\/cancel$/), method: "POST" },
    ]);
  });

  it("surfaces a missing session as a 404 NOT_FOUND ApiError", async () => {
    stubFetch(() =>
      jsonResponse(
        {
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "Instance 'inst' has no live install session",
            details: { action: "pause", instanceId: "inst", reason: "NO_SESSION" },
          },
        },
        404,
      ),
    );
    const error = await instancesApi.installPause("inst").then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "NOT_FOUND",
      message: "Instance 'inst' has no live install session",
      httpStatus: 404,
      details: { action: "pause", instanceId: "inst", reason: "NO_SESSION" },
    });
  });

  it("surfaces a disallowed state transition as a 409 CONFLICT ApiError", async () => {
    stubFetch(() =>
      jsonResponse(
        {
          success: false,
          error: {
            code: "CONFLICT",
            message: "Install for instance 'inst' is not paused (current phase: DOWNLOADING)",
            details: { action: "resume", instanceId: "inst", reason: "NOT_PAUSED", phase: "DOWNLOADING" },
          },
        },
        409,
      ),
    );
    const error = await instancesApi.installResume("inst").then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "CONFLICT",
      httpStatus: 409,
      details: { action: "resume", instanceId: "inst", reason: "NOT_PAUSED", phase: "DOWNLOADING" },
    });
  });
});

describe("useInstallControl failure handling", () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    installStore.setState({ active: { inst: snapshot("DOWNLOADING") } });
    toastStore.setState({ toasts: [] });
  });

  function renderControl() {
    const wrapper = (props: { children: JSX.Element }) => (
      <QueryClientProvider client={client}>{props.children}</QueryClientProvider>
    );
    return renderHook(() => useInstallControl(), { wrapper });
  }

  it("warns and clears the stale snapshot when the session is gone (404)", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { calls } = stubFetch((call) => {
      if (call.method === "POST") {
        return jsonResponse(
          { success: false, error: { code: "NOT_FOUND", message: "Instance 'inst' has no live install session" } },
          404,
        );
      }
      return jsonResponse({ success: true, data: null });
    });
    const { result } = renderControl();
    result.mutate({ id: "inst", action: "pause" });

    await vi.waitFor(() => expect(installStore.getState().active["inst"]).toBeUndefined());
    expect(toastStore.getState().toasts).toMatchObject([
      { severity: "warning", message: "安装会话已结束，无法暂停，已刷新安装状态" },
    ]);
    // The stale snapshot was re-read from the backend before clearing.
    expect(calls.some((c) => c.method === "GET" && c.url.endsWith("/api/v1/instances/inst/install"))).toBe(true);
    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["instances", "inst"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["instances"] });
  });

  it("warns on a 409 conflict and refreshes the snapshot to the backend state", async () => {
    stubFetch((call) => {
      if (call.method === "POST") {
        return jsonResponse(
          {
            success: false,
            error: {
              code: "CONFLICT",
              message: "Install for instance 'inst' is not paused (current phase: DOWNLOADING)",
            },
          },
          409,
        );
      }
      return jsonResponse({ success: true, data: snapshot("PAUSED") });
    });
    const { result } = renderControl();
    result.mutate({ id: "inst", action: "resume" });

    await vi.waitFor(() => expect(toastStore.getState().toasts.length).toBe(1));
    expect(toastStore.getState().toasts[0]).toMatchObject({
      severity: "warning",
      message: "当前安装状态无法继续：Install for instance 'inst' is not paused (current phase: DOWNLOADING)",
    });
    await vi.waitFor(() => expect(installStore.getState().active["inst"]?.phase).toBe("PAUSED"));
  });

  it("shows an error toast when the backend is unreachable", async () => {
    stubFetch(() => {
      throw new TypeError("fetch failed");
    });
    const { result } = renderControl();
    result.mutate({ id: "inst", action: "cancel" });

    await vi.waitFor(() => expect(toastStore.getState().toasts.length).toBe(1));
    expect(toastStore.getState().toasts[0]).toMatchObject({
      severity: "error",
      message: "无法连接后端服务，请确认后端已启动",
    });
    // A failed snapshot refresh drops the stale live panel instead of leaving it stuck.
    await vi.waitFor(() => expect(installStore.getState().active["inst"]).toBeUndefined());
  });

  it("stays quiet on success and invalidates the instance queries", async () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    stubFetch(() =>
      jsonResponse({ success: true, data: { applied: true, paused: true, phase: "DOWNLOADING" } }),
    );
    const { result } = renderControl();
    result.mutate({ id: "inst", action: "pause" });

    await vi.waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["instances", "inst"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["instances"] });
    expect(toastStore.getState().toasts).toEqual([]);
  });
});
