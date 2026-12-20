import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstanceService } from "../src/services/instance-service.js";
import { MinecraftProcessManager, type MinecraftProcessStatus } from "../src/core/process/process-manager.js";
import { EventBus, Events } from "../src/websocket/events.js";
import { AppError } from "../src/errors/index.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
function temp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), "instance-delete-")); dirs.push(d); return d; }
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const row = { id: "inst-1", name: "Inst", minecraftVersion: "1.20.1", loader: "vanilla", loaderVersion: null, javaPath: null, memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: "[]", gameArgs: "{}", width: null, height: null, fullscreen: false, serverIp: null, tags: "[]", favorite: false, preferredAccountId: null, status: "READY", installedAt: null, lastError: null, createdAt: new Date() };

function fixture(guards?: { installs?: { hasSession: (id: string) => boolean }; processes?: { isActive: (id: string) => boolean } }) {
  const dir = temp();
  const instanceDir = path.join(dir, "inst-1");
  fs.mkdirSync(path.join(instanceDir, ".minecraft", "saves"), { recursive: true });
  fs.writeFileSync(path.join(instanceDir, ".minecraft", "saves", "world.dat"), "data");
  const deleteRow = vi.fn().mockResolvedValue(row);
  const findUnique = vi.fn().mockResolvedValue(row);
  const db = { client: { instance: { findUnique, delete: deleteRow } } };
  const publish = vi.fn();
  const service = new InstanceService(makeConfig({ instancesDir: dir }), db as never, { publish } as never, makeLogger());
  if (guards) service.setRuntimeGuards(guards.installs as never, guards.processes as never);
  return { dir, instanceDir, service, deleteRow, findUnique, publish };
}

describe("InstanceService deletion guards", () => {
  it("allows deletion when no runtime guards are attached", async () => {
    const { service, instanceDir } = fixture();
    await expect(service.assertIdle("inst-1")).resolves.toBeUndefined();
    expect(fs.existsSync(instanceDir)).toBe(true);
  });

  it("rejects with INSTALL_IN_PROGRESS while an install session exists", async () => {
    const { service, instanceDir, deleteRow } = fixture({ installs: { hasSession: (id) => id === "inst-1" }, processes: { isActive: () => false } });
    const err = await service.delete("inst-1").catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "INSTALL_IN_PROGRESS", httpStatus: 409, details: { instanceId: "inst-1" } });
    expect(deleteRow).not.toHaveBeenCalled();
    expect(fs.existsSync(instanceDir)).toBe(true);
  });

  it("rejects with LAUNCH_FAILED while the game process is active", async () => {
    const { service, instanceDir, deleteRow } = fixture({ installs: { hasSession: () => false }, processes: { isActive: (id) => id === "inst-1" } });
    const err = await service.delete("inst-1").catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "LAUNCH_FAILED", httpStatus: 409, details: { instanceId: "inst-1" } });
    expect(deleteRow).not.toHaveBeenCalled();
    expect(fs.existsSync(instanceDir)).toBe(true);
  });

  it("allows deletion when the process manager reports the instance idle", async () => {
    const { service, instanceDir, deleteRow, publish } = fixture({ installs: { hasSession: () => false }, processes: { isActive: () => false } });
    await service.delete("inst-1");
    expect(deleteRow).toHaveBeenCalledWith({ where: { id: "inst-1" } });
    expect(fs.existsSync(instanceDir)).toBe(false);
    expect(publish).toHaveBeenCalledWith(Events.INSTANCE_UPDATED, { id: "inst-1", action: "deleted" }, "inst-1");
  });
});

describe("MinecraftProcessManager.isActive", () => {
  it("treats only starting, running and stopping sessions as active", () => {
    const manager = new MinecraftProcessManager(new EventBus(), makeLogger());
    const sessions = (manager as unknown as { sessions: Map<string, { instanceId: string; status: MinecraftProcessStatus }> }).sessions;
    const statuses: MinecraftProcessStatus[] = ["starting", "running", "stopping", "stopped", "crashed"];
    for (const status of statuses) {
      sessions.set(`s-${status}`, { instanceId: "inst-1", status });
    }
    expect(manager.isActive("inst-1")).toBe(true);
    sessions.clear();
    sessions.set("s-stopped", { instanceId: "inst-1", status: "stopped" });
    sessions.set("s-crashed", { instanceId: "inst-1", status: "crashed" });
    expect(manager.isActive("inst-1")).toBe(false);
    expect(manager.isRunning("inst-1")).toBe(false);
    sessions.set("s-starting", { instanceId: "inst-1", status: "starting" });
    expect(manager.isActive("inst-1")).toBe(true);
    expect(manager.isActive("other")).toBe(false);
  });

  it("stops reporting active after a real child exits", async () => {
    const dir = temp();
    const bus = new EventBus();
    const exited = new Promise<void>((resolve) => {
      bus.subscribe((e) => { if (e.type === Events.MINECRAFT_EXIT) resolve(); });
    });
    const manager = new MinecraftProcessManager(bus, makeLogger());
    await manager.start({ sessionId: "s-real", instanceId: "inst-1", command: { javaPath: process.execPath, cwd: dir, args: ["-e", "setTimeout(() => {}, 200)"], env: {} } });
    expect(manager.isActive("inst-1")).toBe(true);
    await exited;
    expect(manager.isActive("inst-1")).toBe(false);
  });
});
