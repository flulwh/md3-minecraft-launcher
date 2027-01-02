import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackupManager } from "../src/instance/BackupManager.js";
import { DuplicateManager } from "../src/instance/DuplicateManager.js";
import { ExportManager } from "../src/instance/ExportManager.js";
import { WorldManager } from "../src/instance/WorldManager.js";
import { InstanceService } from "../src/services/instance-service.js";
import { ContentManager } from "../src/core/content/content-service.js";
import { BackupScheduler } from "../src/core/toolkit/backup-scheduler.js";
import { ToolkitService } from "../src/core/toolkit/toolkit-service.js";
import { loadToolkitState, toolkitStatePath } from "../src/core/toolkit/toolkit-state.js";
import { migrateLegacyContent } from "../src/instance/content-migration.js";
import { gameDirScope, isBroadDir } from "../src/utils/game-dir.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function put(file: string, body: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
const read = (file: string) => fs.readFileSync(file, "utf8");

function fixture(useCustom = true, dataInsideCustom = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "custom-gd-"));
  dirs.push(root);
  const custom = path.join(root, "custom");
  const dataDir = dataInsideCustom ? path.join(custom, "config", "launcher") : path.join(root, "data");
  const sub = (n: string) => path.join(dataDir, n);
  const config = makeConfig({
    dataDir, instancesDir: sub("instances"), backupsDir: sub("backups"), exportsDir: sub("exports"),
    downloadsDir: sub("downloads"), cacheDir: sub("cache"), minecraftDir: sub("minecraft"),
    versionsDir: sub("minecraft/versions"), librariesDir: sub("minecraft/libraries"),
    assetsDir: sub("minecraft/assets"), runtimesDir: sub("runtimes"), logsDir: sub("logs"),
  });
  fs.mkdirSync(config.instancesDir, { recursive: true });
  fs.mkdirSync(custom, { recursive: true });
  const base = {
    id: "a", name: "A", minecraftVersion: "1.20.1", loader: "vanilla", loaderVersion: null, javaPath: null,
    memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: "[]", gameArgs: "{}", width: null, height: null,
    fullscreen: false, serverIp: null, tags: "[]", favorite: false, preferredAccountId: null,
    status: "READY", installedAt: null, lastError: null, createdAt: new Date(),
    customGameDir: useCustom ? custom : null as string | null,
  };
  const rows = new Map<string, typeof base>([["a", base]]);
  let backups: any[] = [];
  let clock = 0;
  const tracked: any[] = [];
  const matches = (row: any, where: any) => Object.entries(where).every(([k, v]: any) =>
    v && typeof v === "object" ? v.in.includes(row[k]) : row[k] === v);
  const db = { client: {
    installedContent: {
      findMany: async ({ where }: any) => tracked.filter((r) => matches(r, where)),
      deleteMany: async ({ where }: any) => { for (let i = tracked.length - 1; i >= 0; i--) if (matches(tracked[i], where)) tracked.splice(i, 1); },
    },
    contentOverride: { deleteMany: async () => ({ count: 0 }) },
    instance: {
      findUnique: async ({ where }: any) => rows.get(where.id) ?? null,
      findMany: async () => [...rows.values()],
      create: async ({ data }: any) => { const r = { ...base, customGameDir: null, status: "CREATED", ...data, id: "b" }; rows.set("b", r); return r; },
      update: async ({ where, data }: any) => Object.assign(rows.get(where.id)!, data),
      delete: async ({ where }: any) => rows.delete(where.id),
    },
    instanceBackup: {
      create: async ({ data }: any) => { clock += 1; const r = { label: null, ...data, id: `bk${clock}`, createdAt: new Date(clock * 1000) }; backups.unshift(r); return r; },
      findMany: async ({ where }: any) => backups.filter((b) => b.instanceId === where.instanceId),
      findUnique: async ({ where }: any) => backups.find((b) => b.id === where.id) ?? null,
      delete: async ({ where }: any) => { backups = backups.filter((b) => b.id !== where.id); },
    },
  } } as never;
  const bus = new EventBus();
  const logger = makeLogger();
  const instances = new InstanceService(config, db, bus, logger);
  const manager = new BackupManager(config, db, bus, instances, logger);
  const toolkit = new ToolkitService({ config, instances, backups: manager, logger } as never);
  const game = useCustom ? custom : path.join(config.instancesDir, "a", ".minecraft");
  fs.mkdirSync(game, { recursive: true });
  return { tracked, root, custom, game, config, base, db, bus, logger, instances, manager, toolkit };
}

describe("custom game directory", () => {
  it("backs up and restores game data without touching unrelated files", async () => {
    const f = fixture();
    put(path.join(f.custom, "saves", "W", "level.dat"), "v1");
    put(path.join(f.custom, "taxes.xlsx"), "mine");
    const backup = await f.manager.create("a");
    expect(backup.fileCount).toBe(1);
    put(path.join(f.custom, "saves", "W", "level.dat"), "v2");
    put(path.join(f.custom, "saves", "New", "level.dat"), "new");
    put(path.join(f.custom, "mods", "later.jar"), "later");
    await f.manager.restore("a", backup.id);
    expect(read(path.join(f.custom, "saves", "W", "level.dat"))).toBe("v1");
    expect(fs.existsSync(path.join(f.custom, "saves", "New"))).toBe(false);
    expect(read(path.join(f.custom, "taxes.xlsx"))).toBe("mine");
    expect(read(path.join(f.custom, "mods", "later.jar"))).toBe("later");
    expect(fs.readdirSync(f.custom).sort()).toEqual(["mods", "saves", "taxes.xlsx"]);
  });

  it("refuses to restore across default and custom layouts", async () => {
    const f = fixture(false);
    put(path.join(f.game, "options.txt"), "x");
    const backup = await f.manager.create("a");
    f.base.customGameDir = f.custom;
    await expect(f.manager.restore("a", backup.id)).rejects.toThrow(/默认游戏目录/);
  });

  it("never archives launcher data nested in the game directory", async () => {
    const f = fixture(true, true);
    put(path.join(f.custom, "config", "a.cfg"), "cfg");
    await f.manager.create("a");
    const second = await f.manager.create("a");
    expect(second.fileCount).toBe(1);
    await expect(f.manager.restore("a", second.id)).rejects.toThrow(/启动器数据目录/);
    expect(await f.manager.list("a")).toHaveLength(2);
  });

  it("is used by content, worlds, export and duplicate, and survives deletion", async () => {
    const f = fixture();
    put(path.join(f.custom, "mods", "m.jar"), "mod");
    put(path.join(f.custom, "saves", "W", "level.dat"), "lvl");
    put(path.join(f.custom, "private.txt"), "secret");
    const content = new ContentManager(f.config, f.db, f.instances, f.bus, f.logger, {} as never, {} as never);
    expect((await content.list("a", "mod")).map((m) => m.fileName)).toEqual(["m.jar"]);
    expect((await content.listWorlds("a")).map((w) => w.name)).toEqual(["W"]);

    const worlds = new WorldManager(f.config, f.instances, f.logger);
    const world = await worlds.exportWorld("a", "W");
    expect(await worlds.importWorldFrom("a", world.path, "Copy.zip")).toBe("Copy");
    expect(fs.existsSync(path.join(f.custom, "saves", "Copy", "level.dat"))).toBe(true);

    const exported = await new ExportManager(f.config, f.instances, f.logger).exportInstance("a");
    expect(new AdmZip(exported.path).getEntries().map((e) => e.entryName).sort()).toEqual([".minecraft/mods/m.jar", "pack.json"]);

    const copy = await new DuplicateManager(f.config, f.instances, f.bus, f.logger).duplicate("a");
    expect(copy.customGameDir).toBeNull();
    expect(read(path.join(copy.gameDir, "mods", "m.jar"))).toBe("mod");
    expect(fs.existsSync(path.join(copy.gameDir, "private.txt"))).toBe(false);

    await f.instances.delete("a");
    expect(fs.existsSync(path.join(f.custom, "mods", "m.jar"))).toBe(true);
  });
});

describe("backup limits and retention", () => {
  it("restores backups beyond the untrusted-import limits", async () => {
    const f = fixture(false);
    const big = path.join(f.game, "big.bin");
    fs.writeFileSync(big, "");
    fs.truncateSync(big, 257 * 1024 * 1024);
    const backup = await f.manager.create("a");
    fs.rmSync(big);
    await f.manager.restore("a", backup.id);
    expect(fs.statSync(big).size).toBe(257 * 1024 * 1024);
  }, 120_000);

  it("prunes automatic backups only after the user sets a retention", async () => {
    const f = fixture(false);
    put(path.join(f.game, "options.txt"), "x");
    for (let i = 0; i < 9; i++) await f.manager.create("a", { kind: "auto" });
    expect(await f.manager.list("a")).toHaveLength(9);
    const manual = await f.manager.create("a");
    await f.toolkit.run("backup.retention", { count: 2 });
    expect(loadToolkitState(f.config.dataDir).backupRetentionEnabled).toBe(true);
    const latest = await f.manager.create("a", { label: "auto-launch" });
    const left = await f.manager.list("a");
    expect(left).toHaveLength(3);
    expect(left.map((b) => b.id)).toEqual(expect.arrayContaining([manual.id, latest.id]));
  });

  it("creates scheduled backups once per interval and skips busy instances", async () => {
    const f = fixture(false);
    put(path.join(f.game, "options.txt"), "x");
    await f.toolkit.run("backup.schedule", { hours: 2 });
    const state = loadToolkitState(f.config.dataDir);
    let busy = true;
    const scheduler = new BackupScheduler({
      schedule: () => ({ hours: state.scheduledBackupHours, since: state.scheduledBackupSince }),
      listInstances: () => f.instances.list(),
      assertIdle: async () => { if (busy) throw new Error("busy"); },
      listBackups: async (id) => (await f.manager.list(id)).map((b) => ({ ...b, createdAt: new Date(due).toISOString() })),
      createBackup: (id, opts) => f.manager.create(id, opts),
      logger: f.logger,
    });
    const due = state.scheduledBackupSince + 2 * 3_600_000;
    expect(await scheduler.tick(due - 1)).toEqual([]);
    expect(await scheduler.tick(due)).toEqual([]);
    busy = false;
    expect(await scheduler.tick(due)).toEqual(["a"]);
    expect(await scheduler.tick(due + 60_000)).toEqual([]);
    expect((await f.manager.list("a"))[0]).toMatchObject({ kind: "auto", label: "scheduled" });
  });
});

describe("dedicated custom game directory", () => {
  function dedicated() {
    const f = fixture();
    put(path.join(f.custom, "options.txt"), "o");
    put(path.join(f.custom, "mods", "m.jar"), "m");
    put(path.join(f.custom, "somemod", "data.json"), "v1");
    put(path.join(f.custom, "logs", "latest.log"), "log");
    put(path.join(f.custom, "versions", "1.20.1", "1.20.1.jar"), "jar");
    put(path.join(f.custom, "launcher_accounts.json"), "{}");
    put(path.join(f.root, "outside", "x.txt"), "x");
    fs.symlinkSync(path.join(f.root, "outside"), path.join(f.custom, "linked"), "junction");
    return f;
  }

  it("includes mod-specific folders in backup, restore, export and duplicate", async () => {
    const f = dedicated();
    const backup = await f.manager.create("a");
    expect(backup.fileCount).toBe(3);
    put(path.join(f.custom, "somemod", "data.json"), "v2");
    fs.rmSync(path.join(f.custom, "options.txt")); // restore follows the recorded scope
    await f.manager.restore("a", backup.id);
    expect(read(path.join(f.custom, "somemod", "data.json"))).toBe("v1");
    expect(read(path.join(f.custom, "logs", "latest.log"))).toBe("log");

    const exported = await new ExportManager(f.config, f.instances, f.logger).exportInstance("a");
    expect(new AdmZip(exported.path).getEntries().map((e) => e.entryName).sort())
      .toEqual([".minecraft/mods/m.jar", ".minecraft/somemod/data.json", "pack.json"]);

    const copy = await new DuplicateManager(f.config, f.instances, f.bus, f.logger).duplicate("a");
    expect(fs.readdirSync(copy.gameDir).sort()).toEqual(["mods", "options.txt", "somemod"]);

    f.base.customGameDir = path.join(f.root, "other");
    await expect(f.manager.restore("a", backup.id)).rejects.toThrow(/改回/);
  });

  it("keeps the allowlist for broad or unmarked directories", () => {
    const f = fixture();
    expect(gameDirScope(f.config, f.custom)).toBe("allowlist");
    const desktop = path.join(f.root, "Desktop");
    put(path.join(desktop, "options.txt"), "o");
    fs.mkdirSync(path.join(desktop, "saves"));
    expect(gameDirScope(f.config, desktop)).toBe("allowlist");
    expect(isBroadDir(path.parse(f.root).root)).toBe(true);
    expect(isBroadDir(os.homedir())).toBe(true);
    expect(isBroadDir(path.dirname(os.homedir()))).toBe(true);
  });

  it("still restores allowlist backups written without a recorded scope", async () => {
    const f = fixture();
    const backup = await f.manager.create("a");
    const zip = new AdmZip();
    zip.addFile(".md3-backup.json", Buffer.from(JSON.stringify({ layout: "custom", gameDir: f.custom })));
    zip.addFile(".minecraft/mods/old.jar", Buffer.from("old"));
    zip.writeZip(path.join(f.config.backupsDir, "a", backup.fileName));
    await f.manager.restore("a", backup.id);
    expect(read(path.join(f.custom, "mods", "old.jar"))).toBe("old");
  });
});

describe("legacy content migration", () => {
  it("moves stranded content once, never overwrites, and leaves natives", async () => {
    const f = fixture();
    const old = path.join(f.config.instancesDir, "a", ".minecraft");
    put(path.join(old, "bin", "1.20.1", "lwjgl.dll"), "n");
    put(path.join(old, "mods", "a.jar"), "a");
    put(path.join(old, "mods", "b.jar"), "old-b");
    put(path.join(old, "mods", "c.jar"), "c");
    put(path.join(old, "saves", "W", "level.dat"), "old");
    put(path.join(old, "saves", "V", "level.dat"), "v");
    put(path.join(old, "config", "iris.properties"), "i");
    put(path.join(f.custom, "mods", "b.jar"), "new-b");
    put(path.join(f.custom, "mods", "c.jar.disabled"), "c");
    put(path.join(f.custom, "saves", "W", "level.dat"), "new");
    put(path.join(f.custom, "config", "x.cfg"), "x");
    f.tracked.push(
      { id: "1", instanceId: "a", type: "mod", fileName: "a.jar" },
      { id: "2", instanceId: "a", type: "mod", fileName: "b.jar" },
      { id: "3", instanceId: "a", type: "datapack", fileName: "W/datapacks/d.zip" },
      { id: "4", instanceId: "a", type: "world", fileName: "W" },
    );
    const run = () => migrateLegacyContent(f.config, (f.db as any).client, f.logger);
    const report = (await run()).get("a")!;
    expect(report.conflicts.sort()).toEqual(["mods/b.jar", "mods/c.jar", "saves/W"]);
    expect(read(path.join(f.custom, "mods", "a.jar"))).toBe("a");
    expect(read(path.join(f.custom, "mods", "b.jar"))).toBe("new-b");
    expect(read(path.join(old, "mods", "b.jar"))).toBe("old-b");
    expect(read(path.join(f.custom, "saves", "W", "level.dat"))).toBe("new");
    expect(read(path.join(old, "saves", "V", "level.dat"))).toBe("v");
    expect(read(path.join(old, "config", "iris.properties"))).toBe("i");
    expect(fs.existsSync(path.join(old, "bin", "1.20.1", "lwjgl.dll"))).toBe(true);
    expect(fs.existsSync(path.join(f.custom, "bin"))).toBe(false);
    expect(f.tracked.map((r) => r.id)).toEqual(["1"]);
    expect((await run()).size).toBe(0);
  });

  it("copies across volumes and retries after a failure", async () => {
    const f = fixture();
    const old = path.join(f.config.instancesDir, "a", ".minecraft");
    put(path.join(old, "saves", "W", "level.dat"), "w");
    f.tracked.push({ id: "1", instanceId: "a", type: "world", fileName: "W" });
    const run = () => migrateLegacyContent(f.config, (f.db as any).client, f.logger);
    const spy = vi.spyOn(fs.promises, "rename").mockRejectedValueOnce(Object.assign(new Error("busy"), { code: "EBUSY" }));
    expect((await run()).get("a")!.failed).toEqual(["saves/W"]);
    spy.mockRejectedValueOnce(Object.assign(new Error("xdev"), { code: "EXDEV" }));
    expect((await run()).get("a")!.moved).toEqual(["saves/W"]);
    expect(read(path.join(f.custom, "saves", "W", "level.dat"))).toBe("w");
    expect(fs.existsSync(path.join(old, "saves"))).toBe(false);
  });
});

describe("legacy retention", () => {
  const load = (state: object) => {
    const f = fixture(false);
    fs.writeFileSync(toolkitStatePath(f.config.dataDir), JSON.stringify(state));
    return { f, enabled: loadToolkitState(f.config.dataDir).backupRetentionEnabled };
  };

  it("enables pruning only with evidence the user set it", async () => {
    expect(load({ backupRetention: 8, featureUsage: { N048: 3 } }).enabled).toBe(false);
    expect(load({ backupRetention: 8, featureUsage: { N046: 1 } }).enabled).toBe(true);
    expect(load({ backupRetention: 8, backupRetentionEnabled: false, featureUsage: { N046: 1 } }).enabled).toBe(true);
    const { f, enabled } = load({ backupRetention: 1 });
    expect(enabled).toBe(true);
    put(path.join(f.game, "options.txt"), "x");
    await f.manager.create("a");
    await f.manager.create("a", { kind: "auto" });
    await f.manager.create("a", { kind: "auto" });
    expect((await f.manager.list("a")).map((b) => b.kind).sort()).toEqual(["auto", "manual"]);
  });
});
