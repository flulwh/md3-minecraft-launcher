import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExportManager, isExcludedFromExport } from "../src/instance/ExportManager.js";
import { ImportManager } from "../src/instance/ImportManager.js";
import { ExtractBudget, MAX_ENTRY_BYTES, MAX_EXTRACT_BYTES, MAX_EXTRACT_ENTRIES } from "../src/utils/zip-safety.js";
import { ValidationError } from "../src/errors/index.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** Rewrites the central-directory uncompressed size of one entry in a zip file. */
function patchCentralSize(file: string, entryName: string, newSize: number): void {
  const buf = fs.readFileSync(file);
  const nameBuf = Buffer.from(entryName, "utf8");
  for (let i = 0; i + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const nameLen = buf.readUInt16LE(i + 28);
    if (nameLen !== nameBuf.length) continue;
    const name = buf.subarray(i + 46, i + 46 + nameLen);
    if (!name.equals(nameBuf)) continue;
    buf.writeUInt32LE(newSize >>> 0, i + 24);
    fs.writeFileSync(file, buf);
    return;
  }
  throw new Error(`entry not found in central directory: ${entryName}`);
}

function md3Archive(dir: string, extra: Record<string, string | Buffer> = {}): string {
  const zip = new AdmZip();
  zip.addFile(
    "pack.json",
    Buffer.from(JSON.stringify({ format: "md3-instance", version: 1, name: "Pkg", minecraftVersion: "1.20.1", loader: "vanilla" })),
  );
  for (const [name, value] of Object.entries(extra)) {
    zip.addFile(name, typeof value === "string" ? Buffer.from(value) : value);
  }
  const file = path.join(dir, `pack-${Math.random().toString(36).slice(2)}.zip`);
  zip.writeZip(file);
  return file;
}

describe("ExtractBudget", () => {
  it("keeps conservative default limits", () => {
    expect(MAX_ENTRY_BYTES).toBe(256 * 1024 ** 2);
    expect(MAX_EXTRACT_BYTES).toBe(4 * 1024 ** 3);
    expect(MAX_EXTRACT_ENTRIES).toBe(200_000);
  });

  it("rejects an entry whose declared header size exceeds the per-file limit", () => {
    const budget = new ExtractBudget();
    expect(() => budget.reserve({ header: { size: MAX_ENTRY_BYTES + 1 } })).toThrow(ValidationError);
    expect(() => budget.reserve({ header: { size: 2 * 1024 ** 3 } })).toThrow(/超大文件/);
  });

  it("rejects aggregate declared bytes above the limit", () => {
    const budget = new ExtractBudget(10, 1000, 800);
    budget.reserve({ header: { size: 600 } });
    expect(() => budget.reserve({ header: { size: 401 } })).toThrow(/总大小超过上限/);
  });

  it("rejects actual bytes that exceed the header declaration (forged size)", () => {
    const budget = new ExtractBudget(10, 1000, 800);
    const entry = { header: { size: 10 } };
    budget.reserve(entry);
    expect(() => budget.commit(entry, 11)).toThrow(/超过声明大小/);
    expect(() => budget.commit(entry, 10)).not.toThrow();
  });

  it("rejects actual bytes above the per-file limit even if declared smaller", () => {
    const budget = new ExtractBudget(10, 1000, 800);
    const entry = { header: { size: 500 } };
    budget.reserve(entry);
    expect(() => budget.commit(entry, 801)).toThrow(/超大文件/);
  });

  it("rejects cumulative committed bytes above the aggregate limit", () => {
    const budget = new ExtractBudget(10, 1000, 800);
    const a = { header: { size: 800 } };
    const b = { header: { size: 800 } };
    budget.commit(a, 800);
    expect(() => budget.commit(b, 800)).toThrow(/总大小超过上限/);
  });

  it("rejects invalid declared sizes", () => {
    const budget = new ExtractBudget();
    expect(() => budget.reserve({ header: { size: -1 } })).toThrow(ValidationError);
    expect(() => budget.reserve({ header: { size: Number.NaN } })).toThrow(ValidationError);
  });
});

describe("ImportManager zip safety", () => {
  function importFixture() {
    const dir = tempDir("zip-import-");
    const root = path.join(dir, "instances");
    const create = vi.fn(async (data: object) => {
      fs.mkdirSync(path.join(root, "new", ".minecraft"), { recursive: true });
      return { id: "new", ...data };
    });
    const instances = {
      create,
      get: vi.fn(async () => ({ id: "new", name: "New" })),
      setStatus: vi.fn(async () => undefined),
      assertIdle: vi.fn(async () => undefined),
      gameDirectory: () => path.join(root, "new", ".minecraft"),
    };
    const manager = new ImportManager(makeConfig({ instancesDir: root }), instances as never, { publish: vi.fn() } as never, makeLogger());
    return { dir, root, create, instances, manager };
  }

  it("imports a normal small md3 archive and commits actual sizes", async () => {
    const f = importFixture();
    const payload = "hello world".repeat(100);
    const file = md3Archive(f.dir, { ".minecraft/config/a.txt": payload, ".minecraft/mods/m.jar": Buffer.from([1, 2, 3]) });
    const result = await f.manager.importFrom(file, "pack.zip");
    expect(result.format).toBe("md3");
    expect(result.fileCount).toBe(2);
    expect(result.pendingInstall).toBe(true);
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "config", "a.txt"), "utf8")).toBe(payload);
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "mods", "m.jar"))).toEqual(Buffer.from([1, 2, 3]));
  });

  it("rejects an archive whose declared header size exceeds the per-file limit before creating an instance", async () => {
    const f = importFixture();
    const file = md3Archive(f.dir, { ".minecraft/options.txt": "settings" });
    patchCentralSize(file, ".minecraft/options.txt", MAX_ENTRY_BYTES + 1);
    await expect(f.manager.importFrom(file, "pack.zip")).rejects.toThrow(/超大文件/);
    expect(f.create).not.toHaveBeenCalled();
  });

  it("rejects an entry whose actual decompressed bytes exceed the forged declared size", async () => {
    const f = importFixture();
    const file = md3Archive(f.dir, { ".minecraft/big.bin": "A".repeat(200_000) });
    patchCentralSize(file, ".minecraft/big.bin", 16);
    await expect(f.manager.importFrom(file, "pack.zip")).rejects.toThrow(ValidationError);
    // A partially created instance is marked BROKEN instead of being left READY.
    expect(f.instances.setStatus).toHaveBeenCalledWith("new", "BROKEN", expect.objectContaining({ lastError: expect.stringContaining("Import failed") }));
    expect(fs.existsSync(path.join(f.root, "new", ".minecraft", "big.bin"))).toBe(false);
  });
});

describe("ExportManager", () => {
  function setup() {
    const dir = tempDir("zip-export-");
    const instancesDir = path.join(dir, "instances");
    const exportsDir = path.join(dir, "exports");
    const instanceId = "inst-1";
    const game = path.join(instancesDir, instanceId, ".minecraft");
    const write = (rel: string, content: string): void => {
      const target = path.join(game, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    };
    write("mods/example.jar", "mod-bytes");
    write("mods/nested/extra.jar", "extra-mod");
    write("config/game.cfg", "config-data");
    write("resourcepacks/pack.zip", "rp");
    write("shaderpacks/shader.zip", "shader");
    write("defaultconfigs/d.cfg", "default");
    write("saves/world/level.dat", "private-world");
    write("logs/latest.log", "private-log");
    write("logs/sub/other.txt", "nested-log");
    write("crash-reports/crash.txt", "private-crash");
    write("screenshots/shot.png", "private-shot");
    write("options.txt", "private-options");
    write("optionsof.txt", "private-options-of");
    write("usercache.json", "private-cache");
    write("launcher_accounts.json", "private-accounts");
    write(".secret", "private-secret");
    write("config/.secret", "private-secret-2");
    write("debug.log", "private-root-log");
    const instances = {
      get: vi.fn(async () => ({ id: instanceId, name: "My Pack", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: "0.15.0" })),
      assertIdle: vi.fn(async () => undefined),
    };
    const config = makeConfig({ instancesDir, exportsDir });
    const manager = new ExportManager(config, instances as never, makeLogger());
    return { dir, instancesDir, exportsDir, instanceId, game, manager, config, instances };
  }

  it("filters private files and keeps shareable content", async () => {
    const f = setup();
    const result = await f.manager.exportInstance(f.instanceId);
    expect(result.path.endsWith(".zip")).toBe(true);
    expect(result.sizeBytes).toBeGreaterThan(0);
    const zip = new AdmZip(result.path);
    const names = zip.getEntries().map((e) => e.entryName.replace(/\\/g, "/"));
    expect(names).toContain("pack.json");
    expect(names).toContain(".minecraft/mods/example.jar");
    expect(names).toContain(".minecraft/mods/nested/extra.jar");
    expect(names).toContain(".minecraft/config/game.cfg");
    expect(names).toContain(".minecraft/resourcepacks/pack.zip");
    expect(names).toContain(".minecraft/shaderpacks/shader.zip");
    expect(names).toContain(".minecraft/defaultconfigs/d.cfg");
    for (const excluded of ["saves", "logs", "crash-reports", "screenshots", "options.txt", "optionsof.txt", "usercache.json", "launcher_accounts.json", ".secret", "debug.log"]) {
      expect(names.some((n) => n.toLowerCase().split("/").includes(excluded) || n.toLowerCase().endsWith("/" + excluded))).toBe(false);
    }
    expect(names.filter((n) => n.includes("saves/") || n.includes("logs/") || n.includes("crash-reports/") || n.includes("screenshots/"))).toEqual([]);
    const manifest = JSON.parse(zip.readAsText("pack.json")) as { format: string; version: number; excluded?: string[] };
    expect(manifest.format).toBe("md3-instance");
    expect(manifest.version).toBe(1);
    expect(manifest.excluded).toEqual(expect.arrayContaining([".minecraft/logs", ".minecraft/saves", ".minecraft/options.txt", ".minecraft/.secret"]));
    expect(manifest.excluded).toContain(".minecraft/launcher_accounts.json");
  });

  it("includes saves only when includeSaves is set", async () => {
    const f = setup();
    const result = await f.manager.exportInstance(f.instanceId, { includeSaves: true });
    const names = new AdmZip(result.path).getEntries().map((e) => e.entryName.replace(/\\/g, "/"));
    expect(names).toContain(".minecraft/saves/world/level.dat");
    expect(names).not.toContain(".minecraft/options.txt");
    expect(names.some((n) => n.includes("logs/"))).toBe(false);
  });

  it("rejects exports above the entry-count limit and leaves no partial file", async () => {
    const f = setup();
    await expect(f.manager.exportInstance(f.instanceId, { maxEntries: 2 })).rejects.toThrow(ValidationError);
    const destDir = path.join(f.exportsDir, f.instanceId);
    const leftovers = fs.existsSync(destDir) ? fs.readdirSync(destDir) : [];
    expect(leftovers).toEqual([]);
  });

  it("exports Modrinth mrpack with index and overrides", async () => {
    const f = setup();
    const result = await f.manager.exportInstance(f.instanceId, { format: "mrpack" });
    expect(result.fileName.endsWith(".mrpack")).toBe(true);
    expect(result.path.endsWith(".mrpack")).toBe(true);
    const zip = new AdmZip(result.path);
    const names = zip.getEntries().map((e) => e.entryName.replace(/\\/g, "/"));
    expect(names).toContain("modrinth.index.json");
    expect(names).toContain("overrides/mods/example.jar");
    expect(names).toContain("overrides/config/game.cfg");
    expect(names.some((n) => n.includes("saves/") || n.includes("logs/"))).toBe(false);
    const index = JSON.parse(zip.readAsText("modrinth.index.json")) as {
      formatVersion: number;
      game: string;
      dependencies: Record<string, string>;
      name: string;
    };
    expect(index.formatVersion).toBe(1);
    expect(index.game).toBe("minecraft");
    expect(index.name).toBe("My Pack");
    expect(index.dependencies.minecraft).toBe("1.20.1");
    expect(index.dependencies["fabric-loader"]).toBe("0.15.0");
  });

  it("rejects exports above the byte limit and leaves no partial file", async () => {
    const f = setup();
    await expect(f.manager.exportInstance(f.instanceId, { maxBytes: 10 })).rejects.toThrow(/过大/);
    const destDir = path.join(f.exportsDir, f.instanceId);
    const leftovers = fs.existsSync(destDir) ? fs.readdirSync(destDir) : [];
    expect(leftovers).toEqual([]);
  });

  it("skips symlinked files and loops without failing", async () => {
    const f = setup();
    const outside = path.join(f.dir, "outside-secret.txt");
    fs.writeFileSync(outside, "outside-secret");
    const link = path.join(f.game, "linked.txt");
    try {
      fs.symlinkSync(outside, link, "file");
    } catch {
      return; // Creating symlinks may require elevated privileges on Windows.
    }
    const result = await f.manager.exportInstance(f.instanceId);
    const names = new AdmZip(result.path).getEntries().map((e) => e.entryName.replace(/\\/g, "/"));
    expect(names).not.toContain(".minecraft/linked.txt");
  });

  it("round-trips an exported archive through ImportManager", async () => {
    const f = setup();
    const exported = await f.manager.exportInstance(f.instanceId);
    const root = path.join(f.dir, "import-target");
    const create = vi.fn(async (data: object) => {
      fs.mkdirSync(path.join(root, "restored", ".minecraft"), { recursive: true });
      return { id: "restored", ...data };
    });
    const instances = {
      create,
      get: vi.fn(async () => ({ id: "restored", name: "Restored" })),
      setStatus: vi.fn(async () => undefined),
      gameDirectory: () => path.join(root, "restored", ".minecraft"),
    };
    const importer = new ImportManager(makeConfig({ instancesDir: root }), instances as never, { publish: vi.fn() } as never, makeLogger());
    const result = await importer.importFrom(exported.path, exported.fileName);
    expect(result.format).toBe("md3");
    expect(result.pendingInstall).toBe(true);
    expect(fs.readFileSync(path.join(root, "restored", ".minecraft", "mods", "example.jar"), "utf8")).toBe("mod-bytes");
    expect(fs.existsSync(path.join(root, "restored", ".minecraft", "saves"))).toBe(false);
    expect(fs.existsSync(path.join(root, "restored", ".minecraft", "options.txt"))).toBe(false);
  });

  it("isExcludedFromExport matches at any depth and is case-insensitive", () => {
    expect(isExcludedFromExport("logs/latest.log")).toBe(true);
    expect(isExcludedFromExport(".minecraft/LOGS/a.txt")).toBe(true);
    expect(isExcludedFromExport(".minecraft/saves/w/level.dat")).toBe(true);
    expect(isExcludedFromExport(".minecraft/saves/w/level.dat", true)).toBe(false);
    expect(isExcludedFromExport(".minecraft/options.txt")).toBe(true);
    expect(isExcludedFromExport(".minecraft/config/options.txt")).toBe(true);
    expect(isExcludedFromExport(".minecraft/mods/a.jar")).toBe(false);
  });
});
