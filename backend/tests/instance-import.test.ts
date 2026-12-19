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
  const manager = new ImportManager(makeConfig({ instancesDir: root }), instances as never, { publish: vi.fn() } as never, makeLogger());
  function archive(index: unknown, extra: Record<string, string> = {}, md3 = false) {
    const zip = new AdmZip();
    zip.addFile(md3 ? "pack.json" : "modrinth.index.json", Buffer.from(JSON.stringify(index)));
    for (const [name, value] of Object.entries(extra)) zip.addFile(name, Buffer.from(value));
    const file = path.join(dir, "pack.zip"); zip.writeZip(file); return file;
  }
  return { manager, archive, create, instances, root };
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
  it("rejects packs with referenced client files before creating an instance", async () => {
    const f = fixture(); const zip = f.archive({ ...index, files: [{ path: "mods/x.jar" }] });
    await expect(f.manager.importFrom(zip, "test.mrpack")).rejects.toThrow(/尚不支持/);
    expect(f.create).not.toHaveBeenCalled();
  });
  it("ignores files explicitly unsupported on clients", async () => {
    const f = fixture(); const zip = f.archive({ ...index, files: [{ env: { client: "unsupported" } }] });
    await expect(f.manager.importFrom(zip, "test.mrpack")).resolves.toMatchObject({ pendingInstall: true });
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
