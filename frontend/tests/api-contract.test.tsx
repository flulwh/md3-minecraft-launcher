// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@solidjs/testing-library";
import { ApiError, http } from "../src/api/http";
import { launchApi } from "../src/api/launcherApi";
import { logsApi } from "../src/api/systemApi";
import type { LiveSession } from "../src/api/types";
import { SystemLogPanel } from "../src/components/SystemLogPanel";
import { qk } from "../src/hooks/queries";
import { dispatchWsEvent } from "../src/layout/AppShell";
import { bindActions, startLaunch, stopSession } from "../src/lib/actions";
import { launchStore } from "../src/stores/launchStore";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function session(status: LiveSession["status"], extra: Partial<LiveSession> = {}): LiveSession {
  return { sessionId: "s1", instanceId: "a", pid: 1, status, startedAtMs: 0, endedAtMs: null, exitCode: null, ...extra };
}

beforeEach(() => {
  launchStore.setState({ byInstance: {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("error envelopes", () => {
  it("keeps a rejected login's message and does not send it twice", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ success: false, error: { code: "AUTH_FAILED", message: "密码错误" } }, 401));
    vi.stubGlobal("fetch", fetchMock);
    await expect(http.post("/api/v1/auth/yggdrasil", {})).rejects.toMatchObject({ code: "AUTH_FAILED", message: "密码错误" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads the envelope message when a raw text request fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      jsonResponse({ success: false, error: { code: "NOT_FOUND", message: "还没有日志" } }, 404)));
    await expect(http.rawText("/log")).rejects.toMatchObject({ code: "NOT_FOUND", message: "还没有日志", httpStatus: 404 });
  });

  it("builds absolute screenshot URLs for the packaged app", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_API_BASE_URL", "http://127.0.0.1:8787");
    const { screenshotsApi } = await import("../src/api/launcherApi");
    expect(screenshotsApi.url("a", "x y.png")).toBe("http://127.0.0.1:8787/api/v1/instances/a/screenshots/x%20y.png");
  });
});

describe("live session reconciliation", () => {
  it("settles running instances the backend no longer knows or reports as crashed", () => {
    launchStore.getState().patch("a", { phase: "running", sessionId: "s1" });
    launchStore.getState().patch("b", { phase: "stopping", sessionId: "s2" });
    launchStore.getState().patch("c", { phase: "launching", sessionId: "s3" });
    launchStore.getState().hydrate([session("crashed", { exitCode: 1, crashReason: "boom" })]);
    expect(launchStore.getState().get("a")).toMatchObject({ phase: "crashed", exitCode: 1, crashReason: "boom" });
    expect(launchStore.getState().get("b").phase).toBe("stopped");
    expect(launchStore.getState().get("c").phase).toBe("launching");
  });

  it("does not revive an exited session from an older list", () => {
    launchStore.getState().patch("a", { phase: "stopped", sessionId: "s1" });
    launchStore.getState().hydrate([session("running")]);
    expect(launchStore.getState().get("a").phase).toBe("stopped");
  });

  it("leaves the stopping state when the backend had nothing to stop", async () => {
    vi.spyOn(launchApi, "stop").mockResolvedValue({ stopped: false });
    const live = vi.spyOn(launchApi, "liveSessions").mockResolvedValue({ live: true, sessions: [] });
    launchStore.getState().patch("a", { phase: "running", sessionId: "s1" });
    await stopSession("a");
    expect(launchStore.getState().get("a").phase).toBe("stopped");

    live.mockResolvedValue({ live: true, sessions: [session("running")] });
    launchStore.getState().patch("a", { phase: "running", sessionId: "s1" });
    await stopSession("a");
    expect(launchStore.getState().get("a").phase).toBe("running");
  });
});

describe("failed preflight", () => {
  it("names the failed checks and drops the previous crash diagnosis", async () => {
    bindActions({
      qc: { getQueryData: (key: readonly unknown[]) => key === qk.accounts ? [{ id: "acc", type: "offline" }] : [] } as never,
      navigate: () => {},
    });
    const checks = [{ name: "Memory", ok: false, detail: "requested 9000MB > system 8000MB" }];
    vi.spyOn(launchApi, "launch").mockRejectedValue(new ApiError("PREFLIGHT_FAILED", "Preflight checks failed", { checks }, 409));
    launchStore.getState().patch("a", { phase: "crashed", sessionId: "old", crashDiagnosis: {} as never });
    await expect(startLaunch("a")).resolves.toBe(false);
    const state = launchStore.getState().get("a");
    expect(state).toMatchObject({ phase: "crashed", sessionId: null, crashDiagnosis: null, lastPreflight: checks });
    expect(state.crashReason).toContain("Memory（requested 9000MB > system 8000MB）");
  });
});

describe("WebSocket cache invalidation", () => {
  function dispatch(type: string, data: unknown): unknown[] {
    const invalidateQueries = vi.fn();
    dispatchWsEvent({ type, timestamp: 0, instanceId: "a", data }, { invalidateQueries } as never);
    return invalidateQueries.mock.calls.map(([arg]) => (arg as { queryKey: unknown }).queryKey);
  }

  it("refreshes live sessions on start and the history and playtime on exit and crash", () => {
    expect(dispatch("minecraft.started", { pid: 1, sessionId: "s1" })).toContainEqual(qk.liveSessions);
    for (const [type, data] of [
      ["minecraft.exit", { exitCode: 0, sessionId: "s1" }],
      ["minecraft.crash", { reason: "spawn failed", sessionId: "s1" }],
    ] as const) {
      const keys = dispatch(type, data);
      expect(keys).toContainEqual(qk.liveSessions);
      expect(keys).toContainEqual(qk.historySessions);
      expect(keys).toContainEqual(qk.playtime);
    }
  });

  it("refreshes worlds, not a content folder, for world and data pack changes", () => {
    for (const kind of ["world", "datapack"]) {
      expect(dispatch("content.changed", { kind })).toEqual([["market", "worlds", "a"], ["market", "installed", "a"]]);
    }
    expect(dispatch("content.changed", { kind: "mod" })).toContainEqual(qk.content("a", "mod"));
  });
});

describe("system log cursor", () => {
  it("restarts from the beginning when the backend's log ids were reset", async () => {
    vi.useFakeTimers();
    const entry = (id: number) => ({ id, time: 0, level: "info" as const, text: `line ${id}` });
    const list = vi.spyOn(logsApi, "list")
      .mockResolvedValueOnce({ logs: [entry(500)], lastId: 500 })
      .mockResolvedValueOnce({ logs: [], lastId: 3 })
      .mockResolvedValue({ logs: [entry(3)], lastId: 3 });
    render(() => <SystemLogPanel />);
    await vi.advanceTimersByTimeAsync(3_100);
    expect(list.mock.calls.map(([params]) => params?.afterId)).toEqual([undefined, 500, undefined]);
  });
});
