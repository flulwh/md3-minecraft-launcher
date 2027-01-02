import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VersionMetadataStore } from "../src/core/version/version-metadata-store.js";
import { VersionResolver } from "../src/core/version/version-resolver.js";
import { HealthChecker } from "../src/instance/HealthChecker.js";
import { createReadinessProbe } from "../src/instance/install-presence.js";
import { InstanceService } from "../src/services/instance-service.js";
import { VersionService } from "../src/services/version-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function put(file: string, content = "x") {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

const artifact = (p?: string) => ({ ...(p ? { path: p } : {}), sha1: "a", size: 1, url: "https://example.test/a" });

function fixture(overrides: Record<string, unknown> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "presence-"));
  dirs.push(root);
  const at = (name: string) => { const d = path.join(root, name); fs.mkdirSync(d); return d; };
  const config = makeConfig({ instancesDir: at("instances"), cacheDir: at("cache"), versionsDir: at("versions"), librariesDir: at("libraries") });
  const logger = makeLogger();
  const manifests = { findVersion: vi.fn(async () => { throw new Error("offline"); }) };
  const store = new VersionMetadataStore(config, {} as never, manifests as never, logger);
  const versions = new VersionService(manifests as never, new VersionResolver(store, logger), store, logger);
  const downloads = { clientJarPath: (r: { jarId: string }) => path.join(config.versionsDir, r.jarId, `${r.jarId}.jar`) };
  const loaders = { get: () => ({ versionIdCandidates: (mc: string, v: string) => [`legacy-${mc}`, `fabric-${v}-${mc}`] }) };
  const row = {
    id: "i1", name: "n", minecraftVersion: "1.0", loader: "vanilla", loaderVersion: null, javaPath: null,
    memoryMinMb: null, memoryMaxMb: 1024, jvmArgs: null, gameArgs: null, width: null, height: null,
    fullscreen: false, serverIp: null, autoBackup: false, tags: null, favorite: false, iconPath: null,
    notes: null, customGameDir: null, preferredAccountId: null, status: "READY",
    installedAt: new Date(), lastError: null, createdAt: new Date(), ...overrides,
  };
  const table = { findUnique: vi.fn(async () => row), findMany: vi.fn(async () => [row]), update: vi.fn() };
  const db = { client: { instance: table } } as never;
  const instances = new InstanceService(config, db, { publish: vi.fn() } as never, logger);
  instances.setReadinessProbe(createReadinessProbe(config, { loaders, versions, downloads } as never));
  const health = new HealthChecker(config, db, instances, versions, downloads as never, loaders as never, logger);
  const cache = put(path.join(config.cacheDir, "version-abc.json"), JSON.stringify({
    id: "1.0", mainClass: "Main", downloads: { client: artifact() },
    libraries: [{ name: "a:b:1", downloads: { artifact: artifact("a/b.jar") } }],
  }));
  const lib = put(path.join(config.librariesDir, "a/b.jar"));
  const jar = (id: string) => put(downloads.clientJarPath({ jarId: id }));
  return { root, store, instances, health, table, manifests, cache, lib, jar };
}

describe("install presence", () => {
  it("recognises a vanilla install whose metadata only lives in the cache", async () => {
    const f = fixture();
    f.jar("1.0");
    const report = await f.health.check("i1");
    expect(report.overall).toBe("healthy");
    expect(report.categories.find((c) => c.id === "libraries")?.message).toContain("1 个库文件");
    expect((await f.instances.get("i1")).status).toBe("READY");
    expect(f.manifests.findVersion).not.toHaveBeenCalled();
  });

  it("keeps a vanilla install with a custom game dir and an evicted cache", async () => {
    const custom = fs.mkdtempSync(path.join(os.tmpdir(), "presence-custom-"));
    dirs.push(custom);
    put(path.join(custom, "mods", "m.jar"));
    const f = fixture({ customGameDir: custom });
    f.jar("1.0");
    expect((await f.health.check("i1")).mods.total).toBe(1);
    fs.rmSync(f.cache);
    expect((await f.instances.get("i1")).status).toBe("READY");
  });

  it("reports a stale READY row consistently without rewriting it", async () => {
    const f = fixture();
    expect((await f.health.check("i1")).overall).toBe("not_installed");
    expect((await f.instances.list())[0]?.status).toBe("CREATED");
    f.jar("1.0");
    fs.rmSync(f.lib);
    expect((await f.health.check("i1")).overall).toBe("issues");
    expect(await f.instances.get("i1")).toMatchObject({ status: "BROKEN", lastError: expect.stringContaining("1 个") });
    expect(f.table.update).not.toHaveBeenCalled();
  });

  it("does not treat a shared vanilla jar as installed for a new instance", async () => {
    const f = fixture({ status: "CREATED", installedAt: null });
    f.jar("1.0");
    expect((await f.health.check("i1")).overall).toBe("not_installed");
  });

  it("follows loader id candidates and inherited jars", async () => {
    const f = fixture({ loader: "fabric", loaderVersion: "0.1" });
    expect((await f.instances.get("i1")).status).toBe("CREATED");
    f.store.saveLocal("fabric-0.1-1.0", { id: "fabric-0.1-1.0", inheritsFrom: "1.0", jar: "1.0" });
    f.jar("1.0");
    expect((await f.health.check("i1")).overall).toBe("healthy");
    expect((await f.instances.get("i1")).status).toBe("READY");
  });
});
