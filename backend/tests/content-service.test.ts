import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { ContentManager } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import type { Database } from "../src/infrastructure/database/database.js";
import type { InstanceService } from "../src/services/instance-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

const tmpRoots: string[] = [];

function newHarness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "content-test-"));
  tmpRoots.push(root);
  const instanceId = "inst-1";
  const gameDir = path.join(root, instanceId, ".minecraft");
  const modsDir = path.join(gameDir, "mods");
  const packsDir = path.join(gameDir, "resourcepacks");
  fs.mkdirSync(modsDir, { recursive: true });
  fs.mkdirSync(packsDir, { recursive: true });

  // In-memory stand-in for the ContentOverride table (override-based kinds only).
  const overrides: Array<{ id: string; instanceId: string; kind: string; fileName: string; worldName: string; enabled: boolean }> = [];
  // In-memory stand-in for market-installed content rows.
  const installedRows: Array<{ instanceId: string; type: string; fileName: string; enabled: boolean }> = [];
  const db = {
    client: {
      installedContent: {
        updateMany: async () => ({}),
        deleteMany: async () => ({}),
        findMany: async (args: unknown) => {
          const a = (args as { where: { instanceId: string; type: { in: string[] } } }).where;
          return installedRows.filter((r) => r.instanceId === a.instanceId && a.type.in.includes(r.type));
        },
      },
      contentOverride: {
        findMany: async () => overrides,
        deleteMany: async (args: unknown) => {
          const a = (args as { where: { instanceId: string; kind: string; fileName: string; worldName: string } }).where;
          for (let i = overrides.length - 1; i >= 0; i--) {
            const o = overrides[i]!;
            if (o.instanceId === a.instanceId && o.kind === a.kind && o.fileName === a.fileName && o.worldName === a.worldName) {
              overrides.splice(i, 1);
            }
          }
          return {};
        },
        findFirst: async (args: unknown) => {
          const a = (args as { where: { instanceId: string; kind: string; fileName: string; worldName: string } }).where;
          return (
            overrides.find(
              (o) =>
                o.instanceId === a.instanceId &&
                o.kind === a.kind &&
                o.fileName === a.fileName &&
                o.worldName === a.worldName,
            ) ?? null
          );
        },
        update: async (args: unknown) => {
          const a = args as { where: { id: string }; data: { enabled: boolean } };
          const o = overrides.find((o) => o.id === a.where.id)!;
          o.enabled = a.data.enabled;
          return o;
        },
        create: async (args: unknown) => {
          const a = args as { data: { instanceId: string; kind: string; fileName: string; worldName: string; enabled: boolean } };
          const rec = { id: `ov-${overrides.length}`, ...a.data };
          overrides.push(rec);
          return rec;
        },
      },
    },
  } as unknown as Database;

  const instances = {
    require: async () => ({}),
    gameDirectory: () => gameDir,
  } as unknown as InstanceService;

  const bus = new EventBus();
  // Existing list/toggle/remove/import tests don't touch the download path or
  // market lookup, so lightweight stubs are sufficient here.
  const downloads = {
    enqueue: () => {
      throw new Error("download stub not configured for this test");
    },
  } as unknown as import("../src/core/download/download-manager.js").DownloadManager;
  const market = {} as unknown as import("../src/core/market/market-service.js").MarketService;
  const manager = new ContentManager(makeConfig({ instancesDir: root }), db, instances, bus, makeLogger(), downloads, market);
  return { manager, modsDir, packsDir, overrides, installedRows, gameDir };
}

afterEach(() => {
  for (const r of tmpRoots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

describe("ContentManager", () => {
  it("lists mods, distinguishing active vs disabled by filename", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.modsDir, "a.jar"), "x");
    fs.writeFileSync(path.join(h.modsDir, "b.jar.disabled"), "x");

    const entries = await h.manager.list("inst-1", "mod");
    expect(entries).toHaveLength(2);
    const a = entries.find((e) => e.fileName === "a.jar")!;
    const b = entries.find((e) => e.fileName === "b.jar")!;
    expect(a.enabled).toBe(true);
    expect(b.enabled).toBe(false);
  });

  it("reports a clean base name for disabled mods", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.modsDir, "optifine.jar.disabled"), "x");
    const entries = await h.manager.list("inst-1", "mod");
    const optifine = entries.find((e) => e.fileName === "optifine.jar")!;
    expect(optifine.enabled).toBe(false);
  });

  it("toggles a mod off and back on by renaming", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.modsDir, "a.jar"), "x");

    await h.manager.setEnabled("inst-1", "mod", "a.jar", false);
    expect(fs.existsSync(path.join(h.modsDir, "a.jar"))).toBe(false);
    expect(fs.existsSync(path.join(h.modsDir, "a.jar.disabled"))).toBe(true);

    await h.manager.setEnabled("inst-1", "mod", "a.jar", true);
    expect(fs.existsSync(path.join(h.modsDir, "a.jar"))).toBe(true);
    expect(fs.existsSync(path.join(h.modsDir, "a.jar.disabled"))).toBe(false);
  });

  it("remove deletes both the active and disabled variants of a mod", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.modsDir, "a.jar"), "x");
    fs.writeFileSync(path.join(h.modsDir, "a.jar.disabled"), "x");

    await h.manager.remove("inst-1", "mod", "a.jar");
    expect(fs.existsSync(path.join(h.modsDir, "a.jar"))).toBe(false);
    expect(fs.existsSync(path.join(h.modsDir, "a.jar.disabled"))).toBe(false);
  });

  it("reject path-traversal file names", async () => {
    const h = newHarness();
    await expect(h.manager.setEnabled("inst-1", "mod", "../evil.jar", false)).rejects.toThrow();
    await expect(h.manager.remove("inst-1", "mod", "a/b.jar")).rejects.toThrow();
  });

  it("resource packs default to enabled and persist overrides", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.packsDir, "packs.zip"), "x");

    const before = await h.manager.list("inst-1", "resourcepack");
    expect(before[0]!.enabled).toBe(true);

    await h.manager.setEnabled("inst-1", "resourcepack", "packs.zip", false);
    const after = await h.manager.list("inst-1", "resourcepack");
    expect(after[0]!.enabled).toBe(false);
  });

  it("returns an empty list when the content directory does not exist", async () => {
    const h = newHarness();
    fs.rmSync(h.modsDir, { recursive: true, force: true });
    await expect(h.manager.list("inst-1", "mod")).resolves.toEqual([]);
  });

  it("imports an uploaded jar via a readable stream", async () => {
    const h = newHarness();
    const savedName = await h.manager.import(
      "inst-1",
      "mod",
      "drag-me.jar",
      Readable.from(Buffer.from("jar-bytes")),
    );
    expect(savedName).toBe("drag-me.jar");
    expect(fs.readFileSync(path.join(h.modsDir, "drag-me.jar"), "utf8")).toBe("jar-bytes");
  });

  it("strips a client-supplied directory prefix on import", async () => {
    const h = newHarness();
    const savedName = await h.manager.import(
      "inst-1",
      "mod",
      "../sneaky/evil.jar",
      Readable.from([Buffer.from("x")]),
    );
    expect(savedName).toBe("evil.jar");
    expect(fs.existsSync(path.join(h.modsDir, "evil.jar"))).toBe(true);
  });

  it("rejects an import whose extension does not match the kind", async () => {
    const h = newHarness();
    await expect(
      h.manager.import("inst-1", "mod", "packs.zip", Readable.from([Buffer.from("x")])),
    ).rejects.toThrow(/only accepts/);
  });

  it("refuses to overwrite an existing file on import", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.modsDir, "a.jar"), "existing");
    await expect(
      h.manager.import("inst-1", "mod", "a.jar", Readable.from([Buffer.from("new")])),
    ).rejects.toThrow(/already exists/);
    expect(fs.readFileSync(path.join(h.modsDir, "a.jar"), "utf8")).toBe("existing");
  });
  it("removes an incomplete staged upload on stream failure", async () => {
    const h = newHarness();
    async function* broken() { yield Buffer.from("partial"); throw new Error("upload failed"); }
    await expect(h.manager.import("inst-1", "mod", "broken.jar", Readable.from(broken()))).rejects.toThrow("upload failed");
    expect(fs.existsSync(path.join(h.modsDir, "broken.jar"))).toBe(false);
    expect(fs.readdirSync(h.modsDir)).toEqual([]);
  });

  it("does not replace a disabled mod with an imported file", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.modsDir, "a.jar.disabled"), "existing");
    await expect(h.manager.import("inst-1", "mod", "a.jar", Readable.from(["new"]))).rejects.toThrow(/already exists/);
    expect(fs.readFileSync(path.join(h.modsDir, "a.jar.disabled"), "utf8")).toBe("existing");
  });

  it("publishes at most one of two concurrent uploads to the same name", async () => {
    const h = newHarness();
    const results = await Promise.allSettled([
      h.manager.import("inst-1", "mod", "same.jar", Readable.from(["one"])),
      h.manager.import("inst-1", "mod", "same.jar", Readable.from(["two"])),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(["one", "two"]).toContain(fs.readFileSync(path.join(h.modsDir, "same.jar"), "utf8"));
    expect(fs.readdirSync(h.modsDir)).toEqual(["same.jar"]);
  });

  it("lists screenshots sorted by newest first and ignores non-png files", async () => {
    const h = newHarness();
    const shots = path.join(h.gameDir, "screenshots");
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, "2026-01-01_10.png"), "png-a");
    fs.writeFileSync(path.join(shots, "2026-01-02_10.png"), "png-b");
    fs.writeFileSync(path.join(shots, "notes.txt"), "not a screenshot");
    fs.utimesSync(path.join(shots, "2026-01-01_10.png"), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    const list = await h.manager.listScreenshots("inst-1");
    expect(list.map((s) => s.name)).toEqual(["2026-01-02_10.png", "2026-01-01_10.png"]);
    expect(list[0]?.sizeBytes).toBe(5);
  });

  it("returns an empty list when the screenshots folder is missing", async () => {
    const h = newHarness();
    expect(await h.manager.listScreenshots("inst-1")).toEqual([]);
  });

  it("renames a screenshot and rejects a colliding or unsafe name", async () => {
    const h = newHarness();
    const shots = path.join(h.gameDir, "screenshots");
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, "shot.png"), "png");
    fs.writeFileSync(path.join(shots, "keep.png"), "keep");
    const renamed = await h.manager.renameScreenshot("inst-1", "shot.png", "日落");
    expect(renamed.name).toBe("日落.png");
    expect(fs.existsSync(path.join(shots, "日落.png"))).toBe(true);
    expect(fs.existsSync(path.join(shots, "shot.png"))).toBe(false);
    await expect(h.manager.renameScreenshot("inst-1", "日落.png", "keep.png")).rejects.toThrow(/同名/);
    await expect(h.manager.renameScreenshot("inst-1", "日落.png", "../keep")).rejects.toThrow(/无效/);
  });

  it("resolves a screenshot inside the folder and rejects traversal", async () => {
    const h = newHarness();
    const shots = path.join(h.gameDir, "screenshots");
    fs.mkdirSync(shots, { recursive: true });
    fs.writeFileSync(path.join(shots, "shot.png"), "png");
    const p = await h.manager.screenshotPath("inst-1", "shot.png");
    expect(fs.readFileSync(p, "utf8")).toBe("png");
    await expect(h.manager.screenshotPath("inst-1", "..\\mods\\a.jar")).rejects.toThrow(/无效/);
    await expect(h.manager.screenshotPath("inst-1", "missing.png")).rejects.toThrow(/不存在/);
  });

  it("lists game logs with latest.log first and rotates after", async () => {
    const h = newHarness();
    const logs = path.join(h.gameDir, "logs");
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, "2026-01-01-1.log.gz"), "gz");
    fs.writeFileSync(path.join(logs, "latest.log"), "latest");
    fs.writeFileSync(path.join(logs, "debug.log"), "debug");
    fs.utimesSync(path.join(logs, "debug.log"), new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    const list = await h.manager.listGameLogs("inst-1");
    expect(list.map((s) => s.name)).toEqual(["latest.log", "2026-01-01-1.log.gz", "debug.log"]);
    expect(await h.manager.listGameLogs("inst-2-fresh")).toBeDefined();
  });

  it("resolves a game log inside the folder and rejects traversal", async () => {
    const h = newHarness();
    const logs = path.join(h.gameDir, "logs");
    fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, "latest.log"), "hello log");
    const p = await h.manager.gameLogPath("inst-1", "latest.log");
    expect(fs.readFileSync(p, "utf8")).toBe("hello log");
    await expect(h.manager.gameLogPath("inst-1", "..\\mods\\a.jar")).rejects.toThrow(/无效/);
    await expect(h.manager.gameLogPath("inst-1", "latest.log.txt")).rejects.toThrow(/无效/);
    await expect(h.manager.gameLogPath("inst-1", "missing.log")).rejects.toThrow(/不存在/);
  });

  it("resource pack toggles update options.txt without touching other lines", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.packsDir, "packs.zip"), "x");
    const options = path.join(h.gameDir, "options.txt");
    fs.writeFileSync(options, 'version:3465\nresourcePacks:["vanilla"]\nfov:0.5\n');

    await h.manager.setEnabled("inst-1", "resourcepack", "packs.zip", true);
    let raw = fs.readFileSync(options, "utf8");
    expect(raw).toContain('resourcePacks:["vanilla","file/packs.zip"]');
    expect(raw).toContain("fov:0.5");

    await h.manager.setEnabled("inst-1", "resourcepack", "packs.zip", false);
    raw = fs.readFileSync(options, "utf8");
    expect(raw).toContain('resourcePacks:["vanilla"]');
    expect(raw).not.toContain("file/packs.zip");
  });

  it("resource pack sync drops dangling entries and creates a missing options.txt", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.packsDir, "packs.zip"), "x");
    const options = path.join(h.gameDir, "options.txt");
    fs.writeFileSync(options, 'resourcePacks:["vanilla","file/gone.zip"]\n');
    await h.manager.setEnabled("inst-1", "resourcepack", "packs.zip", true);
    expect(fs.readFileSync(options, "utf8")).toContain('resourcePacks:["vanilla","file/packs.zip"]');

    const fresh = newHarness();
    fs.writeFileSync(path.join(fresh.packsDir, "p.zip"), "x");
    await fresh.manager.setEnabled("inst-1", "resourcepack", "p.zip", true);
    expect(fs.readFileSync(path.join(fresh.gameDir, "options.txt"), "utf8")).toContain('resourcePacks:["file/p.zip"]');
  });

  it("shader toggles write iris.properties only when a shader mod is installed", async () => {
    const h = newHarness();
    const shaderDir = path.join(h.gameDir, "shaderpacks");
    fs.mkdirSync(shaderDir, { recursive: true });
    fs.writeFileSync(path.join(shaderDir, "glow.zip"), "x");
    const iris = path.join(h.gameDir, "config", "iris.properties");

    await h.manager.setEnabled("inst-1", "shaderpack", "glow.zip", true);
    expect(fs.existsSync(iris)).toBe(false);

    fs.writeFileSync(path.join(h.modsDir, "iris-1.7.jar"), "x");
    await h.manager.setEnabled("inst-1", "shaderpack", "glow.zip", true);
    let props = fs.readFileSync(iris, "utf8");
    expect(props).toContain("shaderPack=glow.zip");
    expect(props).toContain("enableShaders=true");

    await h.manager.setEnabled("inst-1", "shaderpack", "glow.zip", false);
    props = fs.readFileSync(iris, "utf8");
    expect(props).toContain("enableShaders=false");
    expect(props).toContain("shaderPack=glow.zip");
  });

  it("applyPackSelections merges market installs with overrides at launch", async () => {
    const h = newHarness();
    fs.writeFileSync(path.join(h.packsDir, "market.zip"), "x");
    fs.writeFileSync(path.join(h.packsDir, "manual.zip"), "x");
    h.installedRows.push({ instanceId: "inst-1", type: "resourcepack", fileName: "market.zip", enabled: true });
    await h.manager.setEnabled("inst-1", "resourcepack", "manual.zip", false);
    // Simulate the game rewriting options.txt on exit with both packs active.
    const options = path.join(h.gameDir, "options.txt");
    fs.writeFileSync(options, 'resourcePacks:["vanilla","file/manual.zip","file/market.zip"]\n');

    await h.manager.applyPackSelections("inst-1");
    const raw = fs.readFileSync(options, "utf8");
    expect(raw).toContain('resourcePacks:["vanilla","file/market.zip"]');
    expect(raw).not.toContain("file/manual.zip");
  });

  it("applyPackSelections restores a shader selection the game lost on exit", async () => {
    const h = newHarness();
    const shaderDir = path.join(h.gameDir, "shaderpacks");
    fs.mkdirSync(shaderDir, { recursive: true });
    fs.writeFileSync(path.join(shaderDir, "glow.zip"), "x");
    fs.writeFileSync(path.join(h.modsDir, "iris-1.7.jar"), "x");
    await h.manager.setEnabled("inst-1", "shaderpack", "glow.zip", true);
    const iris = path.join(h.gameDir, "config", "iris.properties");
    fs.writeFileSync(iris, "#Iris\nshaderPack=\nenableShaders=false\n");

    await h.manager.applyPackSelections("inst-1");
    const props = fs.readFileSync(iris, "utf8");
    expect(props).toContain("shaderPack=glow.zip");
    expect(props).toContain("enableShaders=true");
  });

});
