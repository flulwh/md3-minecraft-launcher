import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModpackInstaller } from "../src/core/market/modpack-installer.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "modpack-install-")); dirs.push(root);
  const config = makeConfig({ downloadsDir: path.join(root, "downloads"), instancesDir: path.join(root, "instances") });
  fs.mkdirSync(config.downloadsDir, { recursive: true });
  const market = {
    project: vi.fn(async () => ({ id: "proj", provider: "modrinth", name: "Fabulously Optimized", type: "modpack", slug: "fo", description: null, author: null, iconUrl: null, website: null, downloads: 0 })),
    versions: vi.fn(async () => [{
      id: "ver", provider: "modrinth", itemId: "proj", versionName: "1.0", minecraftVersions: ["1.20.1"],
      loader: "fabric", loaders: ["fabric"], fileUrl: "https://cdn.example/fo.mrpack", fileName: "fo.mrpack",
      fileSize: 0, hash: null, dependencies: [], releaseDate: null,
    }]),
  };
  const downloads = {
    enqueue: vi.fn((request: { dest: string }) => {
      const zip = new AdmZip();
      zip.addFile("modrinth.index.json", Buffer.from(JSON.stringify({
        formatVersion: 1, game: "minecraft", name: "FO", dependencies: { minecraft: "1.20.1", "fabric-loader": "0.15.0" }, files: [],
      })));
      zip.writeZip(request.dest);
      return { taskId: "t", outcome: Promise.resolve({ status: "completed", snapshot: { error: undefined } }) };
    }),
  };
  const instance = { id: "inst", name: "FO", minecraftVersion: "1.20.1", loader: "fabric" };
  const imports = { importFrom: vi.fn(async () => ({ instance, pendingInstall: true, fileCount: 0, providerOverride: null })) };
  const installs = { start: vi.fn() };
  const installer = new ModpackInstaller(config, market as never, downloads as never, imports as never, installs as never, makeLogger());
  return { installer, market, downloads, imports, installs, config };
}

describe("modpack one-click installer", () => {
  it("downloads the mrpack, imports it and starts the install engine", async () => {
    const f = fixture();
    const result = await f.installer.install("modrinth", "proj", "ver");
    expect(result).toMatchObject({ provider: "modrinth", projectId: "proj", versionId: "ver", installStarted: true });
    expect(f.downloads.enqueue).toHaveBeenCalledWith(expect.objectContaining({
      urls: ["https://cdn.example/fo.mrpack"], kind: "other", provider: "modrinth",
    }));
    expect(f.imports.importFrom).toHaveBeenCalledWith(expect.stringMatching(/fo\.mrpack$/), "fo.mrpack", expect.objectContaining({ cleanupOnFailure: true, provider: "modrinth" }));
    expect(f.installs.start).toHaveBeenCalledWith("inst");
  });

  it("rejects non-modpack projects and non-archive files before downloading", async () => {
    const f = fixture();
    f.market.project.mockResolvedValueOnce({ id: "proj", provider: "modrinth", name: "Sodium", type: "mod", slug: null, description: null, author: null, iconUrl: null, website: null, downloads: 0 } as never);
    await expect(f.installer.install("modrinth", "proj", "ver")).rejects.toThrow(/not a modpack/);

    const original = f.market.versions.getMockImplementation()!;
    f.market.versions.mockImplementation(async () => {
      const versions = await original();
      return versions.map((entry) => ({ ...entry, fileName: "readme.txt", fileUrl: "https://cdn.example/readme.txt" }));
    });
    await expect(f.installer.install("modrinth", "proj", "ver")).rejects.toThrow(/not an \.mrpack or \.zip/);
    expect(f.downloads.enqueue).not.toHaveBeenCalled();
  });

  it("accepts CurseForge zip archives", async () => {
    const f = fixture();
    const original = f.market.versions.getMockImplementation()!;
    f.market.versions.mockImplementation(async () => {
      const versions = await original();
      return versions.map((entry) => ({ ...entry, fileName: "pack.zip", fileUrl: "https://cdn.example/pack.zip" }));
    });
    await expect(f.installer.install("curseforge", "proj", "ver")).resolves.toMatchObject({ installStarted: true });
    expect(f.imports.importFrom).toHaveBeenCalledWith(expect.stringMatching(/pack\.zip$/), "pack.zip", expect.objectContaining({ provider: "curseforge" }));
  });
});
