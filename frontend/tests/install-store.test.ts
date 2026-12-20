import { beforeEach, describe, expect, it } from "vitest";
import { installStore } from "../src/stores/installStore";
import type { InstallationSnapshot, InstallPhase } from "../src/api/types";

function snapshot(phase: InstallPhase, updatedAt: number): InstallationSnapshot {
  return {
    instanceId: "inst-a",
    phase,
    instanceStatus: phase === "READY" ? "READY" : "INSTALLING",
    progressPct: phase === "READY" ? 100 : 40,
    downloadedBytes: 40,
    totalBytes: 100,
    speedBps: 0,
    etaSec: null,
    tasksDone: 2,
    tasksTotal: 5,
    updatedAt,
  };
}

describe("installStore snapshot ordering", () => {
  beforeEach(() => {
    installStore.setState({ active: {}, latestByInstance: {} });
  });

  it("does not resurrect a cleared terminal install from an older reconnect snapshot", () => {
    installStore.getState().update(snapshot("DOWNLOADING", 100));
    installStore.getState().update(snapshot("READY", 200));
    installStore.getState().clear("inst-a");

    // This represents an active-installs response captured before READY was published.
    installStore.getState().update(snapshot("DOWNLOADING", 100));

    expect(installStore.getState().active["inst-a"]).toBeUndefined();
  });

  it("accepts a newer live snapshot and terminal snapshots at the same timestamp", () => {
    installStore.getState().update(snapshot("DOWNLOADING", 100));
    installStore.getState().update(snapshot("PAUSED", 101));
    installStore.getState().update(snapshot("CANCELLED", 101));

    expect(installStore.getState().active["inst-a"]?.phase).toBe("CANCELLED");
  });
});
