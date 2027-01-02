import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config/env.js";
import { AssetService } from "../src/core/assets/asset-service.js";
import { AuthenticationService } from "../src/core/authentication/authentication-service.js";
import { DownloadManager } from "../src/core/download/download-manager.js";
import { javaProxyArgs, plainMappingsOutput, resolveProcessorArg, runInstallerProcessors, summarizeJavaFailure } from "../src/core/loaders/installer-processors.js";
import { NeoForgeAdapter, withNeoForgeMirror } from "../src/core/loaders/installer-adapters.js";
import { LiteLoaderAdapter } from "../src/core/loaders/liteloader-adapter.js";
import { missingLoaderArtifacts, requiredLoaderArtifacts, writeLoaderArtifacts } from "../src/core/loaders/loader-artifacts.js";
import { neoForgePrefix, selectNeoForgeVersions } from "../src/core/loaders/neoforge-versions.js";
import { prepareNatives } from "../src/core/natives/native-extractor.js";
import type { VersionJson } from "../src/core/version/types.js";
import { VersionMetadataStore } from "../src/core/version/version-metadata-store.js";
import { VersionResolver } from "../src/core/version/version-resolver.js";
import { InstallationManager } from "../src/installation/manager.js";
import { DownloadService } from "../src/services/download-service.js";
import { LaunchService } from "../src/services/launch-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempConfig(): AppConfig {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "launch-regress-"));
  dirs.push(root);
  const at = (name: string) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  return makeConfig({
    env: { DOWNLOAD_CONCURRENCY: 1, LAUNCHER_NAME: "test", LAUNCHER_VERSION: "1" } as AppConfig["env"],
    dataDir: root,
    instancesDir: at("instances"),
    downloadsDir: at("downloads"),
    cacheDir: at("cache"),
    versionsDir: at("versions"),
    librariesDir: at("libraries"),
    assetsDir: at("assets"),
    assetIndexesDir: at("assets/indexes"),
    assetObjectsDir: at("assets/objects"),
  });
}

function touch(file: string, content = "x"): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

function resolverFor(profiles: Record<string, VersionJson>): VersionResolver {
  const store = { getRaw: async (id: string) => ({ json: profiles[id]!, source: "local" }), hasLocal: (id: string) => id in profiles };
  return new VersionResolver(store as unknown as VersionMetadataStore, makeLogger());
}

describe("installation regressions", () => {
  async function setup(opts: { failed?: number; loader?: string; game?: string[] } = {}) {
    const config = tempConfig();
    const loader = opts.loader ?? "vanilla";
    const id = loader === "vanilla" ? "1.21.1" : "1.21.1-forge-52.0.0";
    const resolved = await resolverFor({ [id]: { id, mainClass: "Main", arguments: { game: opts.game ?? [] } } }).resolve(id);
    if (loader !== "vanilla") touch(path.join(config.versionsDir, id, `${id}.json`), "{}");
    const clientJar = touch(path.join(config.versionsDir, id, `${id}.jar`));
    const instance = { id: "i1", minecraftVersion: "1.21.1", loader, loaderVersion: loader === "vanilla" ? null : "52.0.0" };
    const tasks: Array<{ taskId: string; dest: string; status: string }> = [];
    const downloadManager = {
      events: new EventEmitter(),
      list: () => tasks,
      stats: () => ({ aggregateSpeedBps: 0 }),
      pause: vi.fn((t: string) => { tasks.find((x) => x.taskId === t)!.status = "paused"; return true; }),
      cancel: vi.fn((t: string) => { tasks.find((x) => x.taskId === t)!.status = "cancelled"; return true; }),
      resume: vi.fn(() => true),
    };
    const provision = vi.fn(async (_r: unknown, _o: unknown) => ({ failed: opts.failed ?? 0, paused: 0, assetIndex: { objects: {} } }));
    const setStatus = vi.fn(async (..._args: unknown[]) => {});
    const manager = new InstallationManager(
      config,
      { resolve: async () => resolved, hasLocal: () => true } as never,
      { provision, clientJarPath: () => clientJar } as never,
      {} as never,
      { get: () => ({ versionIdCandidates: () => [id], install: async () => id }) } as never,
      { get: async () => instance, setStatus, nativesDirectory: () => path.join(config.instancesDir, "n") } as never,
      { installForInstance: async () => {} } as never,
      downloadManager as never,
      { publish: vi.fn() } as never,
      makeLogger(),
    );
    const plan = { tasks: [{ id: "assets:1", kind: "ASSET", path: config.assetsDir, size: 10, cached: false }], totalBytes: 10, cachedBytes: 0, pendingFiles: 1 };
    return { config, manager, provision, setStatus, tasks, downloadManager, start: () => manager.start("i1", { plan: plan as never }) };
  }

  it("marks a vanilla install READY without a local version json", async () => {
    const h = await setup();
    h.start();
    await vi.waitFor(() => expect(h.setStatus).toHaveBeenCalledWith("i1", "READY", expect.anything()));
  });

  it("fails the install when asset downloads fail", async () => {
    const h = await setup({ failed: 3 });
    h.start();
    await vi.waitFor(() => expect(h.setStatus).toHaveBeenCalledWith("i1", "BROKEN", { lastError: expect.stringContaining("3") }));
  });

  it.each(["pause", "cancel"] as const)("applies %s to individual asset downloads", async (action) => {
    const h = await setup();
    const dest = path.join(h.config.assetObjectsDir, "ab", "abcd");
    h.provision.mockImplementation(async (_r, o) => {
      h.tasks.push({ taskId: "a1", dest, status: "pending" });
      (o as { onAssetsPlanned: (r: unknown[]) => void }).onAssetsPlanned([{ dest, size: 10 }]);
      h.manager[action]("i1");
      return { failed: action === "cancel" ? 1 : 0, paused: action === "pause" ? 1 : 0, assetIndex: { objects: {} } };
    });
    h.start();
    await vi.waitFor(() => expect(h.downloadManager[action]).toHaveBeenCalledWith("a1"));
    if (action === "pause") await vi.waitFor(() => expect(h.manager.snapshot("i1")?.phase).toBe("PAUSED"));
    else await vi.waitFor(() => expect(h.setStatus).toHaveBeenCalledWith("i1", "CREATED"));
  });

  it("accepts a Forge profile without a marker and rejects a missing generated client", async () => {
    const ok = await setup({ loader: "forge" });
    ok.start();
    await vi.waitFor(() => expect(ok.setStatus).toHaveBeenCalledWith("i1", "READY", expect.anything()));

    const bad = await setup({ loader: "forge" });
    writeLoaderArtifacts(path.join(bad.config.versionsDir, "1.21.1-forge-52.0.0"), ["net.minecraftforge:forge:1.21.1-52.0.0:client"]);
    bad.start();
    await vi.waitFor(() => expect(bad.setStatus).toHaveBeenCalledWith("i1", "BROKEN", { lastError: expect.stringContaining("client.jar") }));
  });
});

describe("download regressions", () => {
  it("releases batch waiters for held and restored paused tasks", async () => {
    const config = tempConfig();
    const manager = new DownloadManager(config, { openStream: () => new Promise(() => {}) } as never, makeLogger());
    const req = (n: string) => ({ urls: ["https://example.test/f"], dest: path.join(config.downloadsDir, n), kind: "asset" as const });
    manager.enqueue(req("busy"));
    const queued = manager.enqueue(req("queued"));
    manager.pause(queued.taskId);
    expect((await queued.batchOutcome).status).toBe("paused");
    expect((await manager.enqueueAll([req("queued")])).paused).toBe(1);

    manager.enqueue(req("restored"), { taskId: "r", paused: true });
    const service = new DownloadService(config, manager, {} as never, {} as never, makeLogger(), {} as never, "official");
    const lib = { name: "a:b:1", kind: "class" as const, artifact: { file: req("restored").dest, urls: ["https://example.test/f"] } };
    expect(await service.ensureLibraries([lib])).toBe(1);
    manager.shutdown();
  });

  it("reports planned asset requests and cancellations", async () => {
    const config = tempConfig();
    const enqueueAll = vi.fn(async () => ({ completed: 0, failed: 0, cancelled: 1, paused: 0, failures: [] }));
    const assets = new AssetService(config, {} as never, { enqueueAll } as never, makeLogger(), "official");
    const onPlanned = vi.fn();
    const result = await assets.ensureAssets({ objects: { a: { hash: "a".repeat(40), size: 1 } } }, "1", { onPlanned });
    expect(onPlanned.mock.calls[0]?.[0]).toHaveLength(1);
    expect(result.cancelled).toBe(1);
  });
});

describe("launch regressions", () => {
  async function launch(opts: { mc: string; serverIp?: string; quickPlay?: { world?: string; server?: string }; loader?: string; game?: string[] }) {
    const config = tempConfig();
    const custom = path.join(config.dataDir, "custom");
    touch(path.join(custom, "saves", "w1", "level.dat"));
    const jar = touch(path.join(config.versionsDir, "c.jar"));
    const loader = opts.loader ?? "vanilla";
    const instance = { id: "i1", name: "n", minecraftVersion: opts.mc, loader, loaderVersion: loader === "vanilla" ? null : "1", javaPath: null, memoryMinMb: null, memoryMaxMb: 512, width: null, height: null, customGameDir: custom, serverIp: opts.serverIp ?? null, jvmArgs: null, gameArgs: null };
    const resolved = await resolverFor({ v: { id: "v", mainClass: "Main", javaVersion: { component: "c", majorVersion: 8 }, arguments: { game: opts.game ?? [] } } }).resolve("v");
    const nativesDirectory = vi.fn((_i: string, _v: string, _row?: unknown) => path.join(config.instancesDir, "i1", "bin"));
    const service = new LaunchService(
      config, {} as never, { subscribe: vi.fn() } as never,
      { resolve: async () => resolved, hasLocal: () => true } as never,
      { provision: async () => ({ clientJar: jar, classpathLibraries: [], nativeLibraries: [], assetIndex: null, paused: 0, failed: 0 }) } as never,
      { resolveForLaunch: async () => ({ path: "java", majorVersion: 25 }) } as never,
      { require: async () => instance, prepareDirectories: vi.fn(), gameDirectory: () => path.join(config.instancesDir, "i1"), gameDirectoryOf: () => custom, nativesDirectory } as never,
      { getPublicAccount: async () => ({ id: "a", username: "p", type: "offline" }), getValidMcToken: async () => ({ token: "0", name: "p", uuid: "u" }) } as never,
      { isRunning: () => false, list: () => [] } as never,
      makeLogger(),
      { get: () => ({ versionIdCandidates: () => ["v"] }) } as never,
    );
    vi.spyOn(service as unknown as { previewOnly: () => unknown }, "previewOnly").mockReturnValue({ clientJar: jar, classpathLibraries: [], nativeLibraries: [], assetIndex: null });
    const result = await service.launch({ instanceId: "i1", accountId: "a", dryRun: true, quickPlay: opts.quickPlay });
    return { args: result.command.args.slice(result.command.args.indexOf("Main") + 1), nativesDirectory };
  }

  it("uses quick play for auto-connect on modern versions", async () => {
    const { args, nativesDirectory } = await launch({ mc: "26.3", serverIp: "mc.example.com:25566" });
    expect(args).toEqual(["--quickPlayMultiplayer", "mc.example.com:25566"]);
    expect(nativesDirectory).toHaveBeenCalledWith("i1", "v");
  });

  it("splits host and port for auto-connect on old versions", async () => {
    expect((await launch({ mc: "1.12.2", serverIp: "mc.example.com:25566" })).args).toEqual(["--server", "mc.example.com", "--port", "25566"]);
  });

  it("finds quick-play worlds in a custom game dir and overrides auto-connect", async () => {
    expect((await launch({ mc: "1.21.1", serverIp: "mc.example.com", quickPlay: { world: "w1" } })).args).toEqual(["--quickPlaySingleplayer", "w1"]);
  });

  it("launches Forge without a marker but blocks a missing patched client", async () => {
    await expect(launch({ mc: "1.20.1", loader: "forge" })).resolves.toBeTruthy();
    const game = ["--fml.forgeVersion", "47.2.0", "--fml.mcVersion", "1.20.1", "--fml.forgeGroup", "net.minecraftforge", "--fml.mcpVersion", "20230612.114412"];
    await expect(launch({ mc: "1.20.1", loader: "forge", game })).rejects.toThrow(/Preflight/);
  });
});

describe("version and loader regressions", () => {
  it("extracts natives directly into java.library.path", async () => {
    const config = tempConfig();
    const zip = new AdmZip();
    zip.addFile("lwjgl64.dll", Buffer.from("dll"));
    const file = path.join(config.librariesDir, "n.jar");
    zip.writeZip(file);
    const dir = path.join(config.instancesDir, "bin");
    await prepareNatives([{ name: "n", artifact: { file, urls: [] }, extractExclude: [], targetDirName: "natives-windows" }], dir, async () => {});
    expect(fs.existsSync(path.join(dir, "lwjgl64.dll"))).toBe(true);
  });

  it("keeps per-OS LWJGL variants when merging a child profile", async () => {
    const resolver = resolverFor({
      "1.12.2": { id: "1.12.2", mainClass: "M", libraries: [
        { name: "org.lwjgl.lwjgl:lwjgl:2.9.4", rules: [{ action: "allow" }, { action: "disallow", os: { name: "osx" } }] },
        { name: "org.lwjgl.lwjgl:lwjgl:2.9.2", rules: [{ action: "allow", os: { name: "osx" } }] },
      ] },
      child: { id: "child", inheritsFrom: "1.12.2", libraries: [{ name: "a:b:1" }] },
    });
    expect((await resolver.resolve("child")).libraries.map((l) => l.name)).toEqual(["org.lwjgl.lwjgl:lwjgl:2.9.4", "org.lwjgl.lwjgl:lwjgl:2.9.2", "a:b:1"]);
  });

  it("writes a LiteLoader profile the metadata store accepts", async () => {
    const config = tempConfig();
    const store = new VersionMetadataStore(config, {} as never, {} as never, makeLogger());
    store.saveLocal("1.12.2", { id: "1.12.2", mainClass: "M" });
    const meta = { versions: { "1.12.2": { snapshots: { "com.mumfrey:liteloader": { k: { version: "1.12.2-SNAPSHOT" } } } } } };
    const adapter = new LiteLoaderAdapter({ getJson: async () => meta } as never, store, makeLogger());
    const id = await adapter.install("1.12.2", "1.12.2-SNAPSHOT");
    const resolved = await new VersionResolver(store, makeLogger()).resolve(id);
    expect(resolved.libraries[0]?.downloads?.artifact?.url).toContain("liteloader-1.12.2-SNAPSHOT.jar");
  });

  it("maps, filters and sorts NeoForge versions", () => {
    expect(neoForgePrefix("1.21.1")).toBe("21.1.");
    expect(neoForgePrefix("1.21")).toBe("21.0.");
    expect(neoForgePrefix("26.1")).toBe("26.1.0.");
    expect(neoForgePrefix("26.1.2")).toBe("26.1.2.");
    expect(selectNeoForgeVersions(["21.1.9", "21.1.10", "21.10.1", "21.1.2-beta"], "1.21.1")).toEqual([
      { id: "21.1.10", stable: true }, { id: "21.1.9", stable: true }, { id: "21.1.2-beta", stable: false },
    ]);
    expect(selectNeoForgeVersions(["26.1.0.0-alpha.1+snapshot-1", "26.1.0.1-beta", "26.1.2.5"], "26.1")).toEqual([{ id: "26.1.0.1-beta", stable: false }]);
    expect(withNeoForgeMirror(["https://maven.neoforged.net/releases/a.jar"])[1]).toBe("https://neoforged.forgecdn.net/releases/a.jar");
  });

  it("falls back to mirrors when the NeoForge API fails", async () => {
    const config = tempConfig();
    const serve = (match: string, body: string) => ({
      openStream: vi.fn(async (url: string) => {
        if (!url.includes(match)) throw new Error("timeout");
        return { status: 200, stream: Readable.from([Buffer.from(body)]) };
      }),
    });
    const list = (http: unknown) => new NeoForgeAdapter(config, http as never, {} as never, {} as never, makeLogger()).getVersions("1.21.1");
    expect(await list(serve("forgecdn", "<version>21.1.77</version>"))).toEqual([{ id: "21.1.77", stable: true }]);
    expect(await list(serve("/neoforge/list/1.21.1", '[{"version":"21.1.5"}]'))).toEqual([{ id: "21.1.5", stable: true }]);
  });

  it("fetches literal processor inputs and plain mappings through the launcher", async () => {
    const config = tempConfig();
    const installerJar = path.join(config.downloadsDir, "i.jar");
    const zip = new AdmZip();
    zip.addFile("x", Buffer.from("x"));
    zip.writeZip(installerJar);
    const download = vi.fn(async (_url: string, dest: string) => { touch(dest); });
    const downloadClientMappings = vi.fn(async () => true);
    await runInstallerProcessors({
      installerJar,
      profile: {
        data: { OUT: { client: "[a:b:1:mappings@txt]" } },
        libraries: [{ name: "a:in:1@zip", downloads: { artifact: { url: "https://example.test/in.zip" } } }],
        processors: [
          { jar: "a:tool:1", args: ["--task", "DOWNLOAD_MOJMAPS", "--version", "1.20.1", "--side", "{SIDE}", "--output", "{OUT}"] },
          { jar: "a:tool:1", args: ["--input", "[a:in:1@zip]"] },
        ],
      },
      librariesDir: config.librariesDir,
      workDir: config.downloadsDir,
      minecraftVersion: "1.20.1",
      ensureClientJar: async () => "client.jar",
      downloadClientMappings,
      pickJava: async () => "java",
      download,
      defaultMaven: "https://example.test/",
      timeoutMs: 1000,
    }).catch(() => undefined); // the fake tool jar has no manifest
    expect(downloadClientMappings).toHaveBeenCalledWith(path.join(config.librariesDir, "a/b/1/b-1-mappings.txt"));
    expect(download.mock.calls.map((c) => c[0])).toContain("https://example.test/in.zip");
    expect(plainMappingsOutput(["--task", "DOWNLOAD_MOJMAPS", "--sanitize", "--output", "o"])).toBeNull();
  });

  it("forwards proxies and summarizes Java failures", () => {
    expect(javaProxyArgs("http://127.0.0.1:7890")).toContain("-Dhttps.proxyPort=7890");
    expect(javaProxyArgs(null)).toEqual([]);
    expect(summarizeJavaFailure("start\njava.io.IOException: boom\n\tat a.B.c(B.java:1)")).toBe("java.io.IOException: boom");
  });

  it("resolves installer processor arguments and infers legacy patched clients", () => {
    const libs = path.resolve("libs");
    expect(resolveProcessorArg("[a.b:c:1]", {}, libs)).toBe(path.join(libs, "a/b/c/1/c-1.jar"));
    expect(resolveProcessorArg("'lit'", {}, libs)).toBe("lit");
    expect(resolveProcessorArg("{ROOT}/libraries/", { ROOT: "r" }, libs)).toBe("r/libraries/");
    const files = requiredLoaderArtifacts({ versionsDir: "v", librariesDir: libs, versionId: "x", libraries: [], gameArgs: ["--fml.neoForgeVersion", "21.1.77", "--fml.mcVersion", "1.21.1", "--fml.neoFormVersion", "20240808.144430"] });
    expect(missingLoaderArtifacts(files)).toEqual([path.join(libs, "net/neoforged/neoforge/21.1.77/neoforge-21.1.77-client.jar")]);
  });
});

describe("account rename regressions", () => {
  const uuid = "123456781234123412341234567890ab";
  function setup() {
    const row = { id: "acc", type: "microsoft", username: "microsoft:Old", accessToken: "t", profiles: [{ id: uuid, name: "Old", isActive: true }] };
    const account = {
      findFirst: vi.fn(async () => row),
      findUnique: vi.fn(async () => null),
      update: vi.fn(async () => row),
      create: vi.fn(async () => { throw new Error("duplicate profile id"); }),
    };
    const microsoft = { pollDeviceLogin: async () => ({ accessToken: "a", refreshToken: "r", expiresAt: new Date(), profile: { id: uuid, name: "New", skins: [], capes: [] } }) };
    const ygg = { authenticate: async () => ({ accessToken: "a", clientToken: "c", profiles: [{ id: uuid, name: "New" }] }) };
    const service = new AuthenticationService(makeConfig(), { client: { account } } as never, ygg as never, { encrypt: (s: string) => s } as never, makeLogger(), microsoft as never);
    return { service, account };
  }
  const expectRenamed = (account: ReturnType<typeof setup>["account"], type: string) =>
    expect(account.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "acc" },
      data: expect.objectContaining({
        username: `${type}:New`,
        profiles: expect.objectContaining({ update: { where: { id: uuid }, data: expect.objectContaining({ name: "New" }) } }),
      }),
    }));

  it("renames an existing Microsoft account matched by UUID", async () => {
    const { service, account } = setup();
    await service.pollMicrosoftLogin("code");
    expectRenamed(account, "microsoft");
  });

  it("renames an existing Yggdrasil profile matched by UUID", async () => {
    const { service, account } = setup();
    await service.loginYggdrasil("u", "p");
    expectRenamed(account, "yggdrasil");
  });
});
