import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ContentManager } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";
import type { MarketVersion } from "../src/core/market/models/market-version.js";

const dirs: string[] = [];
function version(id: string, changes: Partial<MarketVersion> = {}): MarketVersion {
  return { id, itemId: "project", provider: "modrinth", versionName: id,
    minecraftVersions: ["1.20.1"], loader: "fabric", loaders: ["fabric", "quilt"],
    fileUrl: `https://example.test/${id}`, fileName: `${id}.jar`, fileSize: 1,
    hash: null, dependencies: [], releaseDate: null, ...changes };
}

function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "market-test-")); dirs.push(root);
  const modDir = path.join(root, "mods"); fs.mkdirSync(modDir);
  const old = version("old");
  const newer = version("new");
  const projects: Record<string, ReturnType<typeof project>> = { project: project("project") };
  const versions: Record<string, MarketVersion[]> = { project: [newer, old] };
  const state = {
    items: [{ id: "item-db", provider: "modrinth", externalId: "project", name: "project", type: "mod" }],
    versions: [{ id: "version-db", itemId: "item-db", versionName: "old", fileUrl: old.fileUrl }],
    installed: [{ id: "installed-db", instanceId: "instance", marketItemId: "item-db", versionId: "version-db", type: "mod", fileName: "old.jar", enabled: true, installedAt: new Date() }],
    failDownload: false, failDatabase: false, downloads: [] as string[],
  };
  fs.writeFileSync(path.join(modDir, "old.jar"), "old contents");
  const db: any = {};
  const client: any = {
    marketItem: {
      findUnique: async ({ where }: any) => state.items.find(x => x.provider === where.provider_externalId.provider && x.externalId === where.provider_externalId.externalId) ?? null,
      upsert: async ({ where, create }: any) => {
        let row = state.items.find(x => x.externalId === where.provider_externalId.externalId);
        if (!row) { row = { id: `item-${state.items.length}`, ...create }; state.items.push(row!); }
        return row;
      },
    },
    marketVersion: {
      findUnique: async ({ where }: any) => state.versions.find(x => x.id === where.id) ?? null,
      findFirst: async ({ where }: any) => state.versions.find(x => x.itemId === where.itemId && x.fileUrl === where.fileUrl) ?? null,
      create: async ({ data }: any) => { const row = { id: `v-${state.versions.length}`, ...data }; state.versions.push(row); return row; },
      update: async ({ where, data }: any) => { const row = state.versions.find(x => x.id === where.id)!; Object.assign(row, data); return row; },
    },
    installedContent: {
      findMany: async ({ where, include }: any) => state.installed.filter(x => x.instanceId === where.instanceId && (!where.marketItemId || x.marketItemId === where.marketItemId)).map(x => include ? { ...x, marketItem: state.items.find(i => i.id === x.marketItemId) } : x),
      delete: async ({ where }: any) => { state.installed = state.installed.filter(x => x.id !== where.id); },
      create: async ({ data }: any) => { if (state.failDatabase) throw new Error("database failed"); const row = { id: `install-${state.installed.length}`, installedAt: new Date(), ...data }; state.installed.push(row); return row; },
      updateMany: async ({ where, data }: any) => { for (const x of state.installed) if (x.instanceId === where.instanceId && x.type === where.type && x.fileName === where.fileName) Object.assign(x, data); },
      deleteMany: async ({ where }: any) => { state.installed = state.installed.filter(x => !(x.instanceId === where.instanceId && x.type === where.type && x.fileName === where.fileName)); },
    },
    contentDependency: { deleteMany: async () => {}, create: async () => {} },
    contentOverride: { findMany: async () => [] },
    $transaction: async (fn: any) => {
      const backup = structuredClone({ items: state.items, versions: state.versions, installed: state.installed });
      try { return await fn(client); } catch (err) { Object.assign(state, backup); throw err; }
    },
  };
  db.client = client;
  const instances = { require: async () => ({ minecraftVersion: "1.20.1", loader: "quilt" }), gameDirectory: () => root };
  const market = { project: async (_p: string, id: string) => projects[id], versions: async (_p: string, id: string) => versions[id] ?? [], version: async (_p: string, id: string) => Object.values(versions).flat().find(v => v.id === id) };
  const downloads = { enqueue: ({ dest, urls }: any) => { state.downloads.push(urls[0]); if (!state.failDownload) fs.writeFileSync(dest, "new contents"); return { outcome: Promise.resolve(state.failDownload ? { status: "failed", snapshot: { error: "offline" } } : { status: "completed" }) }; } };
  const manager = new ContentManager(makeConfig(), db, instances as any, new EventBus(), makeLogger(), downloads as any, market as any);
  return { manager, state, projects, versions, modDir, newer };
}
function project(id: string) { return { id, provider: "modrinth" as const, name: id, type: "mod" as const, slug: null, description: null, author: null, iconUrl: null, website: null, downloads: 0 }; }
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

describe("market and instance integration", () => {
  it("keeps a disabled mod disabled when applying updates", async () => {
    const h = harness();
    await h.manager.setEnabled("instance", "mod", "old.jar", false);
    expect((await h.manager.applyMarketUpdates("instance")).updated).toEqual(["project"]);
    expect(fs.readdirSync(h.modDir)).toEqual(["new.jar.disabled"]);
    expect(h.state.installed[0]).toMatchObject({ fileName: "new.jar", enabled: false });
  });
  it("installs the data pack release of a hybrid mod project into a world", async () => {
    const h = harness();
    const world = path.join(h.modDir, "..", "saves", "W");
    fs.mkdirSync(world, { recursive: true }); fs.writeFileSync(path.join(world, "level.dat"), "x");
    h.versions.project!.unshift(version("dp", { loaders: ["datapack"], loader: "datapack", fileName: "dp.zip" }));
    const result = await h.manager.installMarket("instance", "modrinth", "project", "dp", { worldName: "W" });
    expect(result).toMatchObject({ kind: "datapack", type: "datapack" });
    await expect(h.manager.installMarket("instance", "modrinth", "project", "dp", { type: "datapack" })).rejects.toThrow(/世界存档/);
    await h.manager.installMarket("instance", "modrinth", "project", "new");
    expect(h.state.installed.map(x => x.fileName).sort()).toEqual(["W/datapacks/dp.zip", "new.jar"]);
  });
  it("keeps the existing mod and record when the new download fails", async () => {
    const h = harness(); h.state.failDownload = true;
    await expect(h.manager.installMarket("instance", "modrinth", "project", "new")).rejects.toThrow(/Failed to download/);
    expect(fs.readFileSync(path.join(h.modDir, "old.jar"), "utf8")).toBe("old contents");
    expect(h.state.installed[0]?.versionId).toBe("version-db");
  });
  it("restores the existing file when the database transaction fails", async () => {
    const h = harness(); h.state.failDatabase = true;
    await expect(h.manager.installMarket("instance", "modrinth", "project", "new")).rejects.toThrow(/database failed/);
    expect(fs.readFileSync(path.join(h.modDir, "old.jar"), "utf8")).toBe("old contents");
    expect(fs.existsSync(path.join(h.modDir, "new.jar"))).toBe(false);
    expect(h.state.installed[0]?.versionId).toBe("version-db");
  });
  it("replaces a version after successful download and accepts any supported loader", async () => {
    const h = harness(); await h.manager.installMarket("instance", "modrinth", "project", "new");
    expect(fs.existsSync(path.join(h.modDir, "old.jar"))).toBe(false);
    expect(fs.readFileSync(path.join(h.modDir, "new.jar"), "utf8")).toBe("new contents");
    expect(h.state.installed.map(x => x.fileName)).toEqual(["new.jar"]);
  });
  it("rejects an incompatible instance before touching its files", async () => {
    const h = harness(); h.newer.loaders = ["forge"];
    await expect(h.manager.installMarket("instance", "modrinth", "project", "new")).rejects.toThrow(/not compatible with loader/);
    expect(h.state.downloads).toHaveLength(0);
    expect(fs.existsSync(path.join(h.modDir, "old.jar"))).toBe(true);
  });
  it("resolves required unpinned dependencies and ignores optional dependencies", async () => {
    const h = harness(); h.projects.dep = project("dep");
    h.versions.dep = [version("dep-v", { itemId: "dep" })];
    h.newer.dependencies = [
      { dependencyId: "dep", versionId: null, name: null, type: "required" },
      { dependencyId: "optional", versionId: "optional-v", name: null, type: "optional" },
    ];
    await h.manager.installMarket("instance", "modrinth", "project", "new");
    expect(h.state.downloads).toEqual(["https://example.test/dep-v", "https://example.test/new"]);
    expect(fs.existsSync(path.join(h.modDir, "dep-v.jar"))).toBe(true);
  });
  it("resolves a required dependency identified only by version", async () => {
    const h = harness(); h.projects.dep = project("dep");
    h.versions.dep = [version("dep-v", { itemId: "dep" })];
    h.newer.dependencies = [{ dependencyId: null, versionId: "dep-v", name: null, type: "required" }];
    await h.manager.installMarket("instance", "modrinth", "project", "new");
    expect(fs.existsSync(path.join(h.modDir, "dep-v.jar"))).toBe(true);
  });
  it("leaves the parent version unchanged when a required dependency cannot be resolved", async () => {
    const h = harness();
    h.newer.dependencies = [{ dependencyId: "missing", versionId: null, name: null, type: "required" }];
    h.projects.missing = project("missing");
    await expect(h.manager.installMarket("instance", "modrinth", "project", "new")).rejects.toThrow(/No compatible version/);
    expect(fs.existsSync(path.join(h.modDir, "old.jar"))).toBe(true);
  });
  it("updates market state on toggle and removal", async () => {
    const h = harness(); await h.manager.setEnabled("instance", "mod", "old.jar", false);
    expect((await h.manager.listMarket("instance"))[0]?.enabled).toBe(false);
    await h.manager.remove("instance", "mod", "old.jar");
    expect(await h.manager.listMarket("instance")).toEqual([]);
    expect(h.state.installed).toHaveLength(0);
  });
});
