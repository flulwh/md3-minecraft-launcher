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
  const manager = new ImportManager(makeConfig({ instancesDir: root }), instances as never, { publish: vi.fn() } as never, makeLogger(), downloads as never);
  function archive(index: unknown, extra: Record<string, string> = {}, md3 = false) {
    const zip = new AdmZip();
    zip.addFile(md3 ? "pack.json" : "modrinth.index.json", Buffer.from(JSON.stringify(index)));
    for (const [name, value] of Object.entries(extra)) zip.addFile(name, Buffer.from(value));
    const file = path.join(dir, "pack.zip"); zip.writeZip(file); return file;
  }
  return { manager, archive, create, instances, root, downloads };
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
});
