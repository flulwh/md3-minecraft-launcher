import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { downloadStore } from "../src/stores/downloadStore";
import { launchStore } from "../src/stores/launchStore";
import { launchApi } from "../src/api/launcherApi";
import type { DownloadTaskSnapshot } from "../src/api/types";

beforeEach(() => {
  downloadStore.setState({ overrides: {}, lastEventAt: 0 });
  launchStore.setState({ byInstance: {} });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("frontend state reconciliation", () => {
  it("keeps live download progress and removes completed or missing tasks", () => {
    const progress = (taskId: string) => ({ taskId, kind: "asset", progressPct: 50,
      receivedBytes: 5, totalBytes: 10, speedBps: 1, etaSec: 5 });
    downloadStore.getState().onProgressBatch([progress("active"), progress("done"), progress("missing")]);
    downloadStore.getState().applyInitial([
      { taskId: "active", status: "downloading" },
      { taskId: "done", status: "completed" },
    ] as DownloadTaskSnapshot[]);
    expect(Object.keys(downloadStore.getState().overrides)).toEqual(["active"]);
  });

  it("removes a batch of completed downloads in one update", () => {
    const progress = (taskId: string) => ({ taskId, kind: "asset", progressPct: 50,
      receivedBytes: 5, totalBytes: 10, speedBps: 1, etaSec: 5 });
    downloadStore.getState().onProgressBatch([progress("a"), progress("b"), progress("c")]);
    const before = downloadStore.getState().overrides;
    downloadStore.getState().onCompletedBatch(["a", "b", "missing"]);
    expect(Object.keys(downloadStore.getState().overrides)).toEqual(["c"]);
    expect(downloadStore.getState().overrides).not.toBe(before);

    const unchanged = downloadStore.getState().overrides;
    downloadStore.getState().onCompletedBatch(["missing"]);
    expect(downloadStore.getState().overrides).toBe(unchanged);
  });

  it("checks the backend before timing out a launch and handles instances independently", async () => {
    vi.useFakeTimers();
    const live = vi.spyOn(launchApi, "liveSessions").mockResolvedValue({ live: true, sessions: [
      { instanceId: "a", sessionId: "sa", status: "running", pid: 10 },
    ] } as Awaited<ReturnType<typeof launchApi.liveSessions>>);
    for (const [id, session] of [["a", "sa"], ["b", "sb"]]) {
      launchStore.getState().patch(id, { phase: "preparing" });
      launchStore.getState().onStarting(id, session, null);
    }
    await vi.advanceTimersByTimeAsync(90_000);
    expect(live).toHaveBeenCalledTimes(2);
    expect(launchStore.getState().get("a").phase).toBe("running");
    expect(launchStore.getState().get("b").phase).toBe("stopped");
  });

  it("does not declare a process stopped when the backend is unreachable", async () => {
    vi.useFakeTimers();
    vi.spyOn(launchApi, "liveSessions").mockRejectedValue(new Error("offline"));
    launchStore.getState().patch("a", { phase: "preparing" });
    launchStore.getState().onStarting("a", "sa", null);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(launchStore.getState().get("a").phase).toBe("launching");
    launchStore.getState().onStarted("a", "sa", 10);
  });
});

describe("launch response ordering", () => {
  it("does not overwrite a started or exited session with a late launch response", async () => {
    const { bindActions, startLaunch } = await import("../src/lib/actions");
    const { qk } = await import("../src/hooks/queries");
    const account = { id: "account", type: "offline" };
    bindActions({
      qc: { getQueryData: (key: readonly unknown[]) => key === qk.accounts ? [account] : [] } as never,
      navigate: () => {},
    });
    let finish!: (value: Awaited<ReturnType<typeof launchApi.launch>>) => void;
    vi.spyOn(launchApi, "launch").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const pending = startLaunch("a");
    launchStore.getState().onStarting("a", "sa", 10);
    launchStore.getState().onStarted("a", "sa", 10);
    launchStore.getState().onExit("a", "sa", 0);
    finish({ sessionId: "sa", pid: 10, preflight: { success: true, checks: [] } } as Awaited<ReturnType<typeof launchApi.launch>>);
    await pending;
    expect(launchStore.getState().get("a").phase).toBe("stopped");
  });
});
