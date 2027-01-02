import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultToolkitState, loadToolkitState, saveToolkitState } from "../src/core/toolkit/toolkit-state.js";
import { setDownloadSpeedLimitBps, getDownloadSpeedLimitBps } from "../src/core/download/download-throttle.js";

describe("toolkit state", () => {
  it("round-trips persisted launcher tool preferences", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flu-toolkit-"));
    const state = defaultToolkitState();
    state.speedLimitKBps = 512;
    state.allowMultiInstance = false;
    saveToolkitState(dir, state);
    const loaded = loadToolkitState(dir);
    expect(loaded.speedLimitKBps).toBe(512);
    expect(loaded.allowMultiInstance).toBe(false);
  });

  it("applies a download speed cap", () => {
    setDownloadSpeedLimitBps(2048);
    expect(getDownloadSpeedLimitBps()).toBe(2048);
    setDownloadSpeedLimitBps(0);
  });
});
