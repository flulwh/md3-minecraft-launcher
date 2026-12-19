import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstallationManager } from "../src/installation/manager.js";
import { AssetService } from "../src/core/assets/asset-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { vi.useRealTimers(); for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function installManager() {
  return new InstallationManager(makeConfig(), {} as never, {} as never, {} as never, {} as never,
    { get: () => new Promise(() => {}) } as never, {} as never,
    { events: new EventEmitter(), list: () => [] } as never, { publish: vi.fn() } as never, makeLogger());
}
// Exercises the real cancellation race without building a real loader or invoking external services.
function race(manager: InstallationManager, state: { control: "run" | "cancel" }, fn: () => Promise<unknown>) {
  return (manager as unknown as { runLoaderBuildWithCancel: (s: typeof state, f: typeof fn) => Promise<boolean> }).runLoaderBuildWithCancel(state, fn);
}

describe("installation lifecycle reliability", () => {
  it("does not start a second installation while its existing session is paused", () => {
    const manager = installManager();
    manager.start("one");
    const sessions = (manager as unknown as { sessions: Map<string, { phase: string }> }).sessions;
    const session = sessions.get("one")!;
    session.phase = "PAUSED";
    expect(() => manager.start("one")).toThrow(/already being installed/);
    expect(sessions.get("one")).toBe(session);
  });
  it("does not launch a loader build if cancellation was already requested", async () => {
    const fn = vi.fn(async () => {});
    expect(await race(installManager(), { control: "cancel" }, fn)).toBe(true);
    expect(fn).not.toHaveBeenCalled();
  });
  it("clears the cancellation timer when a loader build finishes or fails", async () => {
    vi.useFakeTimers();
    await expect(race(installManager(), { control: "run" }, async () => {})).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await expect(race(installManager(), { control: "run" }, async () => { throw new Error("build failed"); })).rejects.toThrow("build failed");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("stops waiting after cancellation and clears its timer even if build continues", async () => {
    vi.useFakeTimers();
    const state: { control: "run" | "cancel" } = { control: "run" };
    let complete!: () => void;
    const running = race(installManager(), state, () => new Promise<void>((r) => { complete = r; }));
    await Promise.resolve();
    state.control = "cancel";
    await vi.advanceTimersByTimeAsync(250);
    await expect(running).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    complete();
  });
});

describe("asset installation", () => {
  it("plans missing assets with their content checksum and avoids materializing incomplete legacy layouts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "install-assets-")); dirs.push(dir);
    const config = makeConfig({ assetsDir: dir, assetObjectsDir: path.join(dir, "objects") });
    const enqueueAll = vi.fn().mockResolvedValue({ completed: 0, failed: 0, cancelled: 0, paused: 1, failures: [] });
    const service = new AssetService(config, {} as never, { enqueueAll } as never, makeLogger(), "official");
    const hash = "0123456789abcdef0123456789abcdef01234567";
    const index = { objects: { "sounds/test.ogg": { hash, size: 123 } }, virtual: true };
    const plan = await service.plan(index);
    expect(plan.requests[0]).toMatchObject({ sha1: hash, size: 123, kind: "asset" });
    await expect(service.ensureAssets(index, "legacy")).resolves.toMatchObject({ paused: 1 });
    expect(fs.existsSync(service.virtualDirFor("legacy"))).toBe(false);
  });
});
