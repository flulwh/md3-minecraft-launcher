import os from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { raiseProcessPriority } from "../src/core/process/process-priority.js";

describe("raiseProcessPriority", () => {
  beforeEach(() => {
    vi.stubEnv("LAUNCHER_PRIORITY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sets above-normal priority", () => {
    const spy = vi.spyOn(os, "setPriority").mockImplementation(() => undefined);
    raiseProcessPriority(1234);
    expect(spy).toHaveBeenCalledWith(1234, os.constants.priority.PRIORITY_ABOVE_NORMAL);
  });

  it("does nothing when LAUNCHER_PRIORITY=normal", () => {
    vi.stubEnv("LAUNCHER_PRIORITY", "normal");
    const spy = vi.spyOn(os, "setPriority").mockImplementation(() => undefined);
    raiseProcessPriority(1234);
    expect(spy).not.toHaveBeenCalled();
  });

  it("ignores missing or invalid pids", () => {
    const spy = vi.spyOn(os, "setPriority").mockImplementation(() => undefined);
    raiseProcessPriority(undefined);
    raiseProcessPriority(null);
    raiseProcessPriority(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it("silently ignores failures", () => {
    const spy = vi.spyOn(os, "setPriority").mockImplementation(() => {
      throw new Error("EPERM");
    });
    expect(() => raiseProcessPriority(1234)).not.toThrow();
    expect(spy).toHaveBeenCalledOnce();
  });
});
