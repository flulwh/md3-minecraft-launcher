import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorldManager } from "../src/instance/WorldManager.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "world-archive-")); dirs.push(root);
  const instanceId = "inst-1";
  const gameDir = path.join(root, instanceId, ".minecraft");
  const worldDir = path.join(gameDir, "saves", "World");
  fs.mkdirSync(path.join(worldDir, "region"), { recursive: true });
  fs.writeFileSync(path.join(worldDir, "level.dat"), "level-data");
  fs.writeFileSync(path.join(worldDir, "region", "r.0.0.mca"), "region-data");
  const instances = {
    require: vi.fn(async () => ({ id: instanceId })),
    gameDirectory: () => gameDir,
    assertIdle: vi.fn(async () => {}),
  };
  const config = makeConfig({ instancesDir: root, exportsDir: path.join(root, "exports") });
  const manager = new WorldManager(config, instances as never, makeLogger());
  return { manager, root, gameDir, worldDir, instances };
}

describe("WorldManager archives", () => {
  it("exports a single world as a zip containing level.dat", async () => {
    const h = harness();
    const result = await h.manager.exportWorld("inst-1", "World");
    expect(result.fileName).toMatch(/^World-.*\.zip$/);
    expect(result.sizeBytes).toBeGreaterThan(0);
    const zip = new AdmZip(result.path);
    const names = zip.getEntries().map((e) => e.entryName).sort();
    expect(names).toEqual(["level.dat", "region/r.0.0.mca"]);
    expect(zip.readAsText("level.dat")).toBe("level-data");
  });

  it("rejects export while the instance is running", async () => {
    const h = harness();
    h.instances.assertIdle.mockRejectedValueOnce(new Error("running"));
    await expect(h.manager.exportWorld("inst-1", "World")).rejects.toThrow("running");
  });

  it("imports a world zip and deduplicates the world name", async () => {
    const h = harness();
    const source = path.join(h.root, "Incoming.zip");
    const zip = new AdmZip();
    zip.addFile("level.dat", Buffer.from("imported-level"));
    zip.addFile("region/r.1.0.mca", Buffer.from("imported-region"));
    zip.writeZip(source);
    const name = await h.manager.importWorldFrom("inst-1", source, "World.zip");
    expect(name).toBe("World-1");
    expect(fs.readFileSync(path.join(h.gameDir, "saves", "World-1", "level.dat"), "utf8")).toBe("imported-level");
  });

  it("accepts a zip with a single top-level world folder and rejects non-worlds", async () => {
    const h = harness();
    const good = path.join(h.root, "Nested.zip");
    const zip = new AdmZip();
    zip.addFile("MyWorld/level.dat", Buffer.from("nested-level"));
    zip.writeZip(good);
    const name = await h.manager.importWorldFrom("inst-1", good, "MyWorld.zip");
    expect(name).toBe("MyWorld");
    expect(fs.existsSync(path.join(h.gameDir, "saves", "MyWorld", "level.dat"))).toBe(true);

    const bad = path.join(h.root, "Bad.zip");
    const badZip = new AdmZip();
    badZip.addFile("readme.txt", Buffer.from("nope"));
    badZip.writeZip(bad);
    await expect(h.manager.importWorldFrom("inst-1", bad, "Bad.zip")).rejects.toThrow(/level\.dat/);
  });
});
