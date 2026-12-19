import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DuplicateManager } from "../src/instance/DuplicateManager.js";
import { HealthChecker } from "../src/instance/HealthChecker.js";
import { sha1Hex } from "../src/utils/hash.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
function temp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), "instance-test-")); dirs.push(d); return d; }
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const original = {
  id: "source", name: "source", minecraftVersion: "1.20.1", loader: "vanilla", loaderVersion: null,
  javaPath: null, memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: [], gameArgs: {}, width: null,
  height: null, fullscreen: false, serverIp: null, tags: [], status: "CREATED", installedAt: null, lastError: null,
};

describe("instance duplication", () => {
  function fixture(status: string, createSource = true) {
    const dir = temp();
    if (createSource) { fs.mkdirSync(path.join(dir, "source", ".minecraft"), { recursive: true }); fs.writeFileSync(path.join(dir, "source", ".minecraft", "options.txt"), "custom"); }
    fs.mkdirSync(path.join(dir, "copy", ".minecraft"), { recursive: true });
    const setStatus = vi.fn().mockResolvedValue(undefined);
    const instance = { ...original, status };
    const service = { get: vi.fn(async (id: string) => id === "source" ? instance : { ...instance, id: "copy" }), assertIdle: vi.fn(), create: vi.fn(async () => ({ id: "copy" })), setStatus };
    const manager = new DuplicateManager(makeConfig({ instancesDir: dir }), service as never, { publish: vi.fn() } as never, makeLogger());
    return { dir, manager, service, setStatus };
  }
  it("copies isolated data without marking an uninstalled source ready", async () => {
    const { dir, manager, setStatus } = fixture("CREATED");
    await manager.duplicate("source");
    expect(fs.readFileSync(path.join(dir, "copy", ".minecraft", "options.txt"), "utf8")).toBe("custom");
    expect(setStatus).not.toHaveBeenCalled();
    fs.writeFileSync(path.join(dir, "copy", ".minecraft", "options.txt"), "changed");
    expect(fs.readFileSync(path.join(dir, "source", ".minecraft", "options.txt"), "utf8")).toBe("custom");
  });
  it("only propagates readiness from a ready source", async () => {
    const { manager, setStatus } = fixture("READY");
    await manager.duplicate("source");
    expect(setStatus).toHaveBeenCalledWith("copy", "READY", { installedAt: expect.any(Date) });
  });
  it("marks a failed partial copy broken instead of ready", async () => {
    const { manager, setStatus } = fixture("READY", false);
    await expect(manager.duplicate("source")).rejects.toThrow();
    expect(setStatus).toHaveBeenCalledWith("copy", "BROKEN", { lastError: expect.stringContaining("Copy failed") });
  });
});

describe("instance health verification", () => {
  it("detects size and deep checksum failures and does not claim assets were checked", async () => {
    const dir = temp();
    const client = path.join(dir, "client.jar");
    fs.writeFileSync(client, "bad!");
    const row = { ...original, installedAt: new Date() };
    const metadata = { id: "1.20.1", libraries: [], downloads: { client: { size: 4, sha1: sha1Hex("good") } } };
    const checker = new HealthChecker(makeConfig({ instancesDir: dir }), {} as never,
      { require: vi.fn().mockResolvedValue(row), gameDirectory: () => path.join(dir, ".minecraft") } as never,
      { hasLocal: () => true, resolve: async () => metadata } as never,
      { clientJarPath: () => client } as never, {} as never, makeLogger());
    const quick = await checker.check("source");
    expect(quick.corruptFiles).toEqual([]);
    const deep = await checker.check("source", { deep: true });
    expect(deep.corruptFiles).toEqual([{ file: client, reason: "sha1" }]);
    expect(deep.overall).toBe("issues");
    expect(deep.categories.find((c) => c.id === "assets")).toMatchObject({ status: "warn" });
    fs.writeFileSync(client, "short");
    expect((await checker.check("source")).corruptFiles).toEqual([{ file: client, reason: "size" }]);
  });
  it("preserves database errors instead of reporting an instance as missing", async () => {
    const checker = new HealthChecker(makeConfig(), {} as never,
      { require: vi.fn().mockRejectedValue(new Error("database unavailable")) } as never,
      {} as never, {} as never, {} as never, makeLogger());
    await expect(checker.check("source")).rejects.toThrow("database unavailable");
  });
});
