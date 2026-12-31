import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportManager } from "../src/instance/ImportManager.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "import-instance-")); dirs.push(dir);
  const root = path.join(dir, "instances");
  const create = vi.fn(async (data: object) => { fs.mkdirSync(path.join(root, "new", ".minecraft"), { recursive: true }); return { id: "new", ...data }; });
  const instances = { create, get: vi.fn(async () => ({ id: "new", name: "Test" })), setStatus: vi.fn(), gameDirectory: () => path.join(root, "new", ".minecraft") };
  const downloads = {
    enqueue: vi.fn((request: { dest: string }) => {
      fs.mkdirSync(path.dirname(request.dest), { recursive: true });
      fs.writeFileSync(request.dest, "downloaded");
      return { taskId: "task", outcome: Promise.resolve({ status: "completed", snapshot: { error: undefined } }) };
    }),
  };
  const resolve = vi.fn(async (_projectId: number, fileId: number) => ({
    url: `https://cdn.example/${fileId}.jar`,
    fileName: `${fileId}.jar`,
    size: 10,
    sha1: "abc",
    folder: "mods",
  }));
  const manager = new ImportManager(makeConfig({ instancesDir: root }), instances as never, { publish: vi.fn() } as never, makeLogger(), downloads as never, resolve);
  function archive(index: unknown, extra: Record<string, string> = {}, md3 = false) {
    const zip = new AdmZip();
    zip.addFile(md3 ? "pack.json" : "modrinth.index.json", Buffer.from(JSON.stringify(index)));
    for (const [name, value] of Object.entries(extra)) zip.addFile(name, Buffer.from(value));
    const file = path.join(dir, "pack.zip"); zip.writeZip(file); return file;
  }
  function curseForgeArchive(manifest: unknown, extra: Record<string, string> = {}) {
    const zip = new AdmZip();
    zip.addFile("manifest.json", Buffer.from(JSON.stringify(manifest)));
    for (const [name, value] of Object.entries(extra)) zip.addFile(name, Buffer.from(value));
    const file = path.join(dir, "cf.zip"); zip.writeZip(file); return file;
  }
  return { manager, archive, curseForgeArchive, create, instances, root, downloads, resolve, dir };
}
const index = { formatVersion: 1, game: "minecraft", name: "Test", dependencies: { minecraft: "1.20.1", "fabric-loader": "0.15.0" }, files: [] };

describe("instance import", () => {
  it("reads real mrpack dependency fields and applies client overrides last", async () => {
    const f = fixture();
    const zip = f.archive(index, { "client-overrides/config/a.txt": "client", "overrides/config/a.txt": "shared", "server-overrides/config/a.txt": "server" });
    const result = await f.manager.importFrom(zip, "test.mrpack");
    expect(f.create).toHaveBeenCalledWith({ name: "Test", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: "0.15.0" });
    expect(result.pendingInstall).toBe(true);
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "config", "a.txt"), "utf8")).toBe("client");
  });
  it("rejects client files without a download URL before creating an instance", async () => {
    const f = fixture(); const zip = f.archive({ ...index, files: [{ path: "mods/x.jar" }] });
    await expect(f.manager.importFrom(zip, "test.mrpack")).rejects.toThrow(/缺少下载地址/);
    expect(f.create).not.toHaveBeenCalled();
  });
  it("downloads referenced client files into the instance with hash metadata", async () => {
    const f = fixture();
    const zip = f.archive({ ...index, files: [{
      path: "mods/x.jar",
      downloads: ["https://cdn.example/x.jar"],
      hashes: { sha1: "aaaa", sha512: "bbbb" },
      fileSize: 10,
      env: { client: "required" },
    }] });
    await expect(f.manager.importFrom(zip, "test.mrpack")).resolves.toMatchObject({ pendingInstall: true, fileCount: 1 });
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "mods", "x.jar"), "utf8")).toBe("downloaded");
    expect(f.downloads.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      urls: ["https://cdn.example/x.jar"],
      checksum: { algorithm: "sha512", value: "bbbb" },
      size: 10,
    }));
  });
  it("ignores files explicitly unsupported on clients", async () => {
    const f = fixture(); const zip = f.archive({ ...index, files: [{ path: "mods/server-only.jar", env: { client: "unsupported" } }] });
    await expect(f.manager.importFrom(zip, "test.mrpack")).resolves.toMatchObject({ pendingInstall: true });
    expect(f.downloads.enqueue).not.toHaveBeenCalled();
  });
  it("rejects invalid or ambiguous metadata before creating an instance", async () => {
    const f = fixture();
    await expect(f.manager.importFrom(f.archive(null), "bad.mrpack")).rejects.toThrow();
    await expect(f.manager.importFrom(f.archive({ ...index, dependencies: { ...index.dependencies, forge: "1" } }), "bad.mrpack")).rejects.toThrow();
    expect(f.create).not.toHaveBeenCalled();
  });
  it("does not claim a local export contains shared game files", async () => {
    const f = fixture(); const zip = f.archive({ format: "md3-instance", version: 1, name: "Test", minecraftVersion: "1.20.1", loader: "vanilla" }, { ".minecraft/options.txt": "settings" }, true);
    const result = await f.manager.importFrom(zip, "pack.zip");
    expect(result.pendingInstall).toBe(true);
    expect(f.instances.setStatus).not.toHaveBeenCalledWith("new", "READY", expect.anything());
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "options.txt"), "utf8")).toBe("settings");
  });
  it("imports a CurseForge zip, resolves loader metadata and downloads required files", async () => {
    const f = fixture();
    const zip = f.curseForgeArchive({
      manifestType: "minecraftModpack",
      name: "Sky Factory",
      minecraft: { version: "1.20.1", modLoaders: [{ id: "forge-47.2.0", primary: true }] },
      files: [{ projectID: 238222, fileID: 99, required: true }, { projectID: 1, fileID: 2, required: false }],
      overrides: "overrides",
    }, { "overrides/config/pack.txt": "ok" });
    const result = await f.manager.importFrom(zip, "sky.zip");
    expect(result.format).toBe("curseforge");
    expect(f.create).toHaveBeenCalledWith({ name: "Sky Factory", minecraftVersion: "1.20.1", loader: "forge", loaderVersion: "47.2.0" });
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "config", "pack.txt"), "utf8")).toBe("ok");
    expect(fs.readFileSync(path.join(f.root, "new", ".minecraft", "mods", "99.jar"), "utf8")).toBe("downloaded");
    expect(f.resolve).toHaveBeenCalledTimes(1);
  });
  it("imports an override-only CurseForge pack without an API resolver", async () => {
    const f = fixture();
    const manager = new ImportManager(makeConfig({ instancesDir: f.root }), f.instances as never, { publish: vi.fn() } as never, makeLogger(), f.downloads as never);
    const zip = f.curseForgeArchive({
      name: "Local Pack",
      minecraft: { version: "1.21", modLoaders: [{ id: "fabric-0.16.0", primary: true }] },
      files: [],
    }, { "overrides/mods/local.jar": "mod" });
    await expect(manager.importFrom(zip, "local.zip")).resolves.toMatchObject({ format: "curseforge", fileCount: 1 });
  });
  it("rejects CurseForge packs that need remote files when no API key is configured", async () => {
    const f = fixture();
    const manager = new ImportManager(makeConfig({ instancesDir: f.root }), f.instances as never, { publish: vi.fn() } as never, makeLogger(), f.downloads as never);
    const zip = f.curseForgeArchive({
      name: "Needs Key",
      minecraft: { version: "1.20.1", modLoaders: [{ id: "neoforge-21.1.0", primary: true }] },
      files: [{ projectID: 10, fileID: 20, required: true }],
    });
    await expect(manager.importFrom(zip, "needs.zip")).rejects.toThrow(/CURSEFORGE_API_KEY/);
    expect(f.create).not.toHaveBeenCalled();
  });
});
