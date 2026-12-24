import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContentManager } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";
import type { MarketContentType } from "../src/core/market/models/market-item.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function harness(type: MarketContentType, zipEntries: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "market-world-")); dirs.push(root);
  const instanceId = "inst-1";
  const gameDir = path.join(root, instanceId, ".minecraft");
  fs.mkdirSync(path.join(gameDir, "saves", "World"), { recursive: true });
  fs.writeFileSync(path.join(gameDir, "saves", "World", "level.dat"), "level");
  fs.mkdirSync(path.join(gameDir, "saves", "not-a-world"), { recursive: true });

  const rows: Array<Record<string, unknown>> = [];
  const client = {
    marketItem: {
      upsert: vi.fn(async (args: { create: Record<string, unknown> }) => ({ id: "item-1", ...args.create })),
      findUnique: vi.fn(async () => ({ id: "item-1", externalId: "proj", provider: "modrinth", name: "Cool World", type })),
    },
    marketVersion: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async (args: { data: Record<string, unknown> }) => ({ id: "version-1", ...args.data })),
      update: vi.fn(),
      findUnique: vi.fn(async () => null),
    },
    contentDependency: { deleteMany: vi.fn(async () => ({})), create: vi.fn(async () => ({})) },
    installedContent: {
      findMany: vi.fn(async () => rows),
      create: vi.fn(async (args: { data: Record<string, unknown> }) => {
        const row = { id: `row-${rows.length}`, installedAt: new Date(), ...args.data };
        rows.push(row);
        return row;
      }),
      delete: vi.fn(async (args: { where: { id: string } }) => {
        const index = rows.findIndex((row) => row.id === args.where.id);
        if (index >= 0) rows.splice(index, 1);
      }),
    },
    contentOverride: { deleteMany: vi.fn(), findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(client)),
  };
  const instances = {
    require: vi.fn(async () => ({ id: instanceId, minecraftVersion: "1.20.1", loader: "fabric" })),
    gameDirectory: () => gameDir,
    assertIdle: vi.fn(async () => {}),
  };
  const downloads = {
    enqueue: vi.fn((request: { dest: string }) => {
      const zip = new AdmZip();
      for (const [name, value] of Object.entries(zipEntries)) zip.addFile(name, Buffer.from(value));
      zip.writeZip(request.dest);
      return { taskId: "t", outcome: Promise.resolve({ status: "completed", snapshot: { error: undefined } }) };
    }),
  };
  const project = { id: "proj", provider: "modrinth", name: "Cool World", type, slug: null, description: null, author: null, iconUrl: null, website: null, downloads: 0 };
  const version = {
    id: "ver", provider: "modrinth", itemId: "proj", versionName: "1.0", minecraftVersions: ["1.20.1"], loader: null, loaders: [],
    fileUrl: "https://cdn.example/pack.zip", fileName: "pack.zip", fileSize: 0, hash: null, dependencies: [], releaseDate: null,
  };
  const market = { project: vi.fn(async () => project), versions: vi.fn(async () => [version]) };
  const manager = new ContentManager(makeConfig({ instancesDir: root }), { client } as never, instances as never, new EventBus(), makeLogger(), downloads as never, market as never);
  return { manager, gameDir, rows, downloads, client };
}

describe("datapacks and worlds as instance content", () => {
  it("requires an explicit world before installing a data pack", async () => {
    const h = harness("datapack", { "pack.mcmeta": "{}" });
    await expect(h.manager.installMarket("inst-1", "modrinth", "proj", "ver")).rejects.toThrow(/世界存档/);
    expect(h.downloads.enqueue).not.toHaveBeenCalled();
  });

  it("lists only real saves and installs a data pack into the chosen world", async () => {
    const h = harness("datapack", { "pack.mcmeta": "{}", "data/x/function/a.mcfunction": "say hi" });
    const worlds = await h.manager.listWorlds("inst-1");
    expect(worlds.map((w) => w.name)).toEqual(["World"]);
    expect(worlds[0]!.sizeBytes).toBeGreaterThan(0);
    expect(worlds[0]!.datapackCount).toBe(0);

    const result = await h.manager.installMarket("inst-1", "modrinth", "proj", "ver", { worldName: "World" });
    expect(result).toMatchObject({ type: "datapack", kind: "datapack", fileName: "World/datapacks/pack.zip" });
    expect(fs.existsSync(path.join(h.gameDir, "saves", "World", "datapacks", "pack.zip"))).toBe(true);
    expect(h.rows[0]).toMatchObject({ type: "datapack", fileName: "World/datapacks/pack.zip" });
    expect((await h.manager.listWorlds("inst-1"))[0]!.datapackCount).toBe(1);

    // Re-installing the same file must reject without deleting the working copy.
    await expect(h.manager.installMarket("inst-1", "modrinth", "proj", "ver", { worldName: "World" })).rejects.toThrow(/Already installed/);
    expect(fs.existsSync(path.join(h.gameDir, "saves", "World", "datapacks", "pack.zip"))).toBe(true);
  });

  it("extracts a wrapped world archive after stripping its single wrapper folder", async () => {
    const h = harness("world", { "Cool World/level.dat": "level", "Cool World/region/r.0.0.mca": "region", "Cool World/icon.png": "png" });
    const result = await h.manager.installMarket("inst-1", "modrinth", "proj", "ver");
    expect(result).toMatchObject({ type: "world", kind: "world", fileName: "Cool World" });
    expect(fs.readFileSync(path.join(h.gameDir, "saves", "Cool World", "level.dat"), "utf8")).toBe("level");
    expect(fs.existsSync(path.join(h.gameDir, "saves", "Cool World", "region", "r.0.0.mca"))).toBe(true);
    expect(h.rows[0]).toMatchObject({ type: "world", fileName: "Cool World" });

    const again = await h.manager.installMarket("inst-1", "modrinth", "proj", "ver");
    expect(again.fileName).toBe("Cool World (2)");
  });

  it("uninstalls the market record of a world without deleting player progress", async () => {
    const h = harness("world", { "level.dat": "level" });
    const installed = await h.manager.installMarket("inst-1", "modrinth", "proj", "ver");
    const saveDir = path.join(h.gameDir, "saves", installed.fileName);
    fs.writeFileSync(path.join(saveDir, "playerdata.dat"), "progress");
    await h.manager.uninstallMarket("inst-1", "modrinth", "proj");
    expect(fs.existsSync(path.join(saveDir, "playerdata.dat"))).toBe(true);
    expect(h.rows).toHaveLength(0);
  });

  it("rejects world archives without level.dat and never leaves a partial save", async () => {
    const h = harness("world", { "readme.txt": "no level here" });
    await expect(h.manager.installMarket("inst-1", "modrinth", "proj", "ver")).rejects.toThrow(/level\.dat/);
    expect(fs.readdirSync(path.join(h.gameDir, "saves")).filter((n) => !n.startsWith(".")).sort()).toEqual(["World", "not-a-world"].sort());
  });

  it("deletes only real world saves and refuses traversal names", async () => {
    const h = harness("world", { "level.dat": "level" });
    const saves = path.join(h.gameDir, "saves");
    await h.manager.deleteWorld("inst-1", "World");
    expect(fs.existsSync(path.join(saves, "World"))).toBe(false);
    // not-a-world (no level.dat) must refuse and survive
    await expect(h.manager.deleteWorld("inst-1", "not-a-world")).rejects.toThrow(/不存在/);
    expect(fs.existsSync(path.join(saves, "not-a-world"))).toBe(true);
    await expect(h.manager.deleteWorld("inst-1", "..")).rejects.toThrow(/Invalid world name/);
    await expect(h.manager.deleteWorld("inst-1", "../World")).rejects.toThrow(/Invalid world name/);
    await expect(h.manager.deleteWorld("inst-1", ".hidden")).rejects.toThrow(/Invalid world name/);
  });

  it("renames a world save and refuses collisions / missing / invalid names", async () => {
    const h = harness("world", { "level.dat": "level" });
    const saves = path.join(h.gameDir, "saves");
    fs.mkdirSync(path.join(saves, "Other"), { recursive: true });
    fs.writeFileSync(path.join(saves, "Other", "level.dat"), "level");
    const renamed = await h.manager.renameWorld("inst-1", "World", "Renamed");
    expect(renamed.name).toBe("Renamed");
    expect(fs.existsSync(path.join(saves, "World"))).toBe(false);
    expect(fs.readFileSync(path.join(saves, "Renamed", "level.dat"), "utf8")).toBe("level");

    await expect(h.manager.renameWorld("inst-1", "Renamed", "Renamed")).rejects.toThrow(/相同/);
    await expect(h.manager.renameWorld("inst-1", "Renamed", "Other")).rejects.toThrow(/已存在/);
    await expect(h.manager.renameWorld("inst-1", "Missing", "NewName")).rejects.toThrow(/不存在/);
    await expect(h.manager.renameWorld("inst-1", "Renamed", "../evil")).rejects.toThrow(/Invalid world name/);
  });
});
