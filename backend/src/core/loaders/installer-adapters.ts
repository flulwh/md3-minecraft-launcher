import fs from "node:fs";
import path from "node:path";
import { assertInside } from "../../utils/paths.js";
import { activeProxy } from "../../infrastructure/http/proxy.js";
import { missingLoaderArtifacts, patchedClientCoord, writeLoaderArtifacts } from "./loader-artifacts.js";
import { javaProxyArgs, runInstallerProcessors, summarizeJavaFailure } from "./installer-processors.js";
import { parseMavenMetadataVersions, selectNeoForgeVersions } from "./neoforge-versions.js";
import { raiseProcessPriority } from "../process/process-priority.js";

import { execFile } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { HttpClient } from "../../infrastructure/http/http-client.js";
import { AppError, JavaRuntimeNotFoundError, NotFoundError } from "../../errors/index.js";
import { VersionMetadataStore } from "../version/version-metadata-store.js";
import { JavaRuntimeManager } from "../java/java-runtime-manager.js";
import { urlCandidates, MirrorConfig, BMCLAPI_BASE,
 clientJarMirrorUrls } from "../../infrastructure/mirror/mirrors.js";
import { parseMavenName, mavenArtifactPath } from "../libraries/maven.js";
import type { SettingsService } from "../../services/settings-service.js";
import {
  LoaderVersion,
  ModLoaderAdapter,
} from "./mod-loader-adapter.js";

const INSTALL_TIMEOUT_MS = 10 * 60_000;

/** Resolves with a summary of the output: some installers exit 0 after aborting. */
function runInstaller(javaPath: string, installerJar: string, installDir: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      javaPath,
      [...javaProxyArgs(activeProxy()), "-jar", installerJar, "--installClient", installDir],
      // Processor output routinely exceeds execFile's 1 MiB default.
      { timeout: INSTALL_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024 * 1024, cwd: installDir },
      (err, stdout, stderr) => {
        const detail = summarizeJavaFailure(`${stdout}\n${stderr}`);
        if (err) {
          reject(new AppError(
            "LOADER_INSTALL_FAILED",
            `Loader installer failed: ${err.killed ? "timed out" : detail || `exit code ${err.code}`}`,
          ));
        } else resolve(detail);
      },
    );
    raiseProcessPriority(child?.pid);
  });
}

/** Reads a directory into a Set, tolerating a missing/unreadable dir. */
function safeReaddirSet(dir: string): Set<string> {
  try {
    return new Set(fs.readdirSync(dir));
  } catch {
    return new Set();
  }
}

/**
 * Recursively copies every file from srcDir into dstDir, keeping any file that
 * already exists in dstDir. Used to migrate a legacy (pre-junction) loader
 * library directory into the shared library store.
 */
function mergeDirInto(dstDir: string, srcDir: string): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(srcDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      mergeDirInto(dst, src);
    } else if (entry.isFile() && !fs.existsSync(dst)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
  }
}

/** Reports whether a (zip/jar) file contains the named entry. */
async function readZipEntry(zipPath: string, entryName: string): Promise<Buffer | null> {
  // Use dynamic import for yazl (zip library) - optional dependency
  try {
    const { readFileSync } = await import("node:fs");
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(readFileSync(zipPath));
    const entry = zip.getEntry(entryName);
    if (!entry) return null;
    return entry.getData();
  } catch {
    return null;
  }
}

/** Runs a Java CLI (`javaPath <args>`) and rejects on non-zero exit. */
const NEOFORGE_MAVEN = "https://maven.neoforged.net/releases/";
const NEOFORGE_CDN = "https://neoforged.forgecdn.net/releases/";
const LIST_TIMEOUT_MS = 8_000;

function discard(stream: import("node:stream").Readable): void {
  // undici emits an abort error on destroy, which is fatal without a listener.
  stream.on("error", () => undefined);
  stream.destroy();
}

/** Adds the NeoForge CDN right after the official host. */
export function withNeoForgeMirror(urls: string[]): string[] {
  return [...new Set(urls.flatMap((url) =>
    url.startsWith(NEOFORGE_MAVEN) ? [url, NEOFORGE_CDN + url.slice(NEOFORGE_MAVEN.length)] : [url],
  ))];
}

abstract class InstallerAdapter implements ModLoaderAdapter {
  abstract readonly id: "forge" | "neoforge";
  abstract readonly displayName: string;

  constructor(
    protected readonly config: AppConfig,
    protected readonly http: HttpClient,
    protected readonly store: VersionMetadataStore,
    protected readonly javaManager: JavaRuntimeManager,
    protected readonly logger: Logger,
    private readonly mirrorSettings?: SettingsService,
  ) {}

  protected async getMirrorConfig(): Promise<MirrorConfig> {

    if (this.mirrorSettings) return this.mirrorSettings.getMirrorConfig();
    return { mode: "auto" };
  }

  /** e.g. 1.20.1-47.2.0 */
  abstract installerUrl(minecraftVersion: string, loaderVersion: string): string;
  abstract versionId(minecraftVersion: string, loaderVersion: string): string;
  abstract versionIdCandidates(minecraftVersion: string, loaderVersion: string): string[];

  async getVersions(minecraftVersion: string): Promise<LoaderVersion[]> {
    const entries = await this.fetchVersionList(minecraftVersion);
    return entries.map((e) => ({ id: e.version, stable: e.stable ?? true }));

  }

  protected abstract fetchVersionList(minecraftVersion: string): Promise<Array<{ version: string; stable?: boolean }>>;


  async install(
    minecraftVersion: string,
    loaderVersion: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<string> {
    const url = this.installerUrl(minecraftVersion, loaderVersion);
    const predicted = this.versionId(minecraftVersion, loaderVersion);

    // download installer
    const installerDest = path.join(this.config.downloadsDir, `${this.id}-installer-${predicted}.jar`);
    this.logger.info({ loader: this.id, url }, "downloading loader installer");
    await this.download(url, installerDest, onProgress);

    // Try --installClient first, fall back to zip extraction if it fails
    let versionId: string;
    try {
      versionId = await this.installViaClient(installerDest, predicted, minecraftVersion, loaderVersion);
    } catch (err) {
      this.logger.warn(
        { loader: this.id, err },
        "--installClient failed, falling back to installer zip extraction",
      );
      versionId = await this.installViaZipExtraction(installerDest, predicted, minecraftVersion, onProgress);
    }
    const profile = await this.readInstallProfile(installerDest);
    const patched = patchedClientCoord(profile);
    writeLoaderArtifacts(path.join(this.config.versionsDir, versionId), patched ? [patched] : []);
    return versionId;
  }

  private async readInstallProfile(installerJar: string): Promise<Record<string, unknown> | null> {
    const buffer = await readZipEntry(installerJar, "install_profile.json");
    if (!buffer) return null;
    try {
      return JSON.parse(buffer.toString("utf8")) as Record<string, unknown>;
    } catch {
      this.logger.warn({ loader: this.id }, "failed to parse install_profile.json (non-fatal)");
      return null;
    }
  }

  /**
   * Primary installation method: run the installer with --installClient.
   * This is the standard approach that works when network access to Mojang
   * servers is available.
   */
  private async installViaClient(
    installerDest: string,
    predicted: string,
    minecraftVersion: string,
    loaderVersion: string,
  ): Promise<string> {

    // prepare junction root so the installer writes into the shared dirs
    const root = path.join(this.config.minecraftDir, `${this.id}-install-root`);
    const rootVersions = path.join(root, "versions");
    fs.mkdirSync(root, { recursive: true });
    if (!fs.existsSync(rootVersions)) {
      fs.symlinkSync(this.config.versionsDir, rootVersions, "junction");
    }

    // The installer also downloads all of its libraries into <root>/libraries.
    // Junction that to the shared library store so those jars (including
    // local-only artifacts like Forge's client jar) become part of the launch.
    const rootLibraries = path.join(root, "libraries");
    const rootLibStat = (() => {
      try {
        return fs.lstatSync(rootLibraries);
      } catch {
        return null;
      }
    })();
    if (rootLibStat === null) {
      fs.symlinkSync(this.config.librariesDir, rootLibraries, "junction");
    } else if (!rootLibStat.isSymbolicLink()) {
      // Legacy real directory from an earlier install: merge its files into the
      // shared store first, then swap it for a junction.
      mergeDirInto(this.config.librariesDir, rootLibraries);
      fs.rmSync(rootLibraries, { recursive: true, force: true });
      fs.symlinkSync(this.config.librariesDir, rootLibraries, "junction");
    }

    // Newer Forge installers refuse to run without an existing launcher profile
    // ("There is no minecraft launcher profile..."); seed an empty one so the
    // headless install proceeds. Harmless for other installer-based loaders.
    const profilesFile = path.join(root, "launcher_profiles.json");
    if (!fs.existsSync(profilesFile)) {
      fs.writeFileSync(
        profilesFile,
        JSON.stringify({ profiles: {}, selectedProfile: "", clientToken: "", authenticationDatabase: {} }, null, 2),
      );
    }

    // pick a suitable java for the installer
    const javaPath = await this.pickJava(minecraftVersion);

    const before = safeReaddirSet(this.config.versionsDir);

    this.logger.info({ loader: this.id, versionId: predicted }, "running loader installer (headless)");
    const detail = await runInstaller(javaPath, installerDest, root);
    const patched = patchedClientCoord(await this.readInstallProfile(installerDest));
    const patchedCoords = patched ? parseMavenName(patched) : null;
    if (patchedCoords && missingLoaderArtifacts([path.join(this.config.librariesDir, mavenArtifactPath(patchedCoords))]).length > 0) {
      throw new AppError("LOADER_INSTALL_FAILED", `Installer did not produce '${patched}': ${detail}`);
    }

    // Forge changed its version-id scheme for newer Minecraft versions
    // (forge-<mc>-<build> -> <mc>-forge-<build>), so discover the real one
    // instead of trusting the predicted id.
    // Reinstalling creates no new directory, so fall back to known id schemes.
    const known = [predicted, ...this.versionIdCandidates(minecraftVersion, loaderVersion)];
    const produced = this.discoverInstalledVersion(before);
    for (const id of produced ? [produced, ...known] : known) {
      if (await this.validate(id)) {
        this.logger.info({ loader: this.id, versionId: id }, "loader installed");
        return id;
      }
    }
    throw new AppError("LOADER_INSTALL_FAILED", `Installer did not produce '${produced ?? predicted}': ${detail}`);
  }

  /**
   * Fallback installation: parse the installer JAR as a zip file, extract
   * version.json, and save it directly. This avoids the installer's internal
   * downloads which may fail in restricted networks (e.g. China).
   *
   * The extracted version.json contains inheritsFrom and libraries that the
   * repair pipeline will download through our mirror system.
   */
  private async installViaZipExtraction(
    installerDest: string,
    predicted: string,
    minecraftVersion: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<string> {
    this.logger.info({ loader: this.id }, "extracting version profile from installer zip");

    // Modern (shim) installers carry version.json at the zip root; classic
    // pre-1.13 installers embed the same data inside install_profile.json as
    // `versionInfo` instead. Try the root file first, then fall back.
    let versionJson: Record<string, unknown> | null = null;
    const versionJsonBuffer = await readZipEntry(installerDest, "version.json");
    if (versionJsonBuffer) {
      try {
        versionJson = JSON.parse(versionJsonBuffer.toString("utf8"));
      } catch {
        versionJson = null;
      }
    }
    if (versionJson === null) {
      const installProfileBuffer = await readZipEntry(installerDest, "install_profile.json");
      if (installProfileBuffer) {
        try {
          const installProfile = JSON.parse(installProfileBuffer.toString("utf8")) as {
            versionInfo?: unknown;
          };
          const vi = installProfile.versionInfo;
          if (vi && typeof vi === "object" && !Array.isArray(vi)) {
            versionJson = vi as Record<string, unknown>;
            this.logger.info(
              { loader: this.id },
              "no root version.json; using versionInfo from install_profile.json",
            );
          }
        } catch {
          versionJson = null;
        }
      }
    }

    if (versionJson === null || typeof versionJson.id !== "string") {
      throw new AppError(
        "LOADER_INSTALL_FAILED",
        `Installer zip does not contain a usable version profile (neither root version.json nor install_profile.json's versionInfo). The installer may be corrupted or in an unexpected format.`,
      );
    }

    // Determine the actual version ID from the extracted JSON
    const actualId = typeof versionJson.id === "string" ? versionJson.id : predicted;

    const versionFile = this.store.localVersionPath(actualId);
    if (!versionFile) throw new AppError("LOADER_INSTALL_FAILED", `Invalid version id '${actualId}'`);
    assertInside(this.config.versionsDir, versionFile);
    const versionDir = path.dirname(versionFile);
    fs.mkdirSync(versionDir, { recursive: true });

    const installProfile = await this.readInstallProfile(installerDest);
    if (installProfile) {
      fs.writeFileSync(path.join(versionDir, "install_profile.json"), JSON.stringify(installProfile, null, 2));
      fs.mkdirSync(this.config.downloadsDir, { recursive: true });
      const workDir = fs.mkdtempSync(path.join(this.config.downloadsDir, `${this.id}-work-`));
      try {
        await runInstallerProcessors({
          installerJar: installerDest,
          profile: installProfile,
          librariesDir: this.config.librariesDir,
          workDir,
          minecraftVersion,
          ensureClientJar: () => this.ensureClientJar(minecraftVersion, onProgress),
          downloadClientMappings: (dest) => this.downloadClientMappings(minecraftVersion, dest, onProgress),
          pickJava: () => this.pickJava(minecraftVersion),
          download: (url, dest) => this.download(url, dest, onProgress),
          defaultMaven: this.id === "neoforge" ? NEOFORGE_MAVEN : "https://maven.minecraftforge.net/",
          timeoutMs: INSTALL_TIMEOUT_MS,
        });
      } finally {
        fs.rmSync(workDir, { recursive: true, force: true });
      }
    }

    // Written last so a failed build is never mistaken for an installed loader.
    fs.writeFileSync(versionFile, JSON.stringify(versionJson, null, 2));

    if (!(await this.validate(actualId))) {
      throw new AppError("LOADER_INSTALL_FAILED", `Failed to extract usable version from installer`);
    }

    this.logger.info({ loader: this.id, versionId: actualId }, "loader installed via zip extraction");
    return actualId;
  }

  private async ensureClientJar(
    minecraftVersion: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<string> {
    const jar = path.join(this.config.versionsDir, minecraftVersion, `${minecraftVersion}.jar`);
    assertInside(this.config.versionsDir, jar);
    if (fs.existsSync(jar)) return jar;
    const mirror = await this.getMirrorConfig();
    const mirrored = clientJarMirrorUrls(minecraftVersion, mirror);
    const { json } = await this.store.getRaw(minecraftVersion);
    const official = json.downloads?.client?.url ? urlCandidates(json.downloads.client.url, mirror) : [];
    const urls = mirror.mode === "bmclapi" || mirror.mode === "custom" ? [...mirrored, ...official] : [...official, ...mirrored];
    const err = await this.downloadFirstTo(urls, jar, onProgress);
    if (err !== null || !fs.existsSync(jar)) {
      throw err instanceof Error ? err : new NotFoundError(`Vanilla client jar '${minecraftVersion}'`);
    }
    return jar;
  }

  private async downloadClientMappings(
    minecraftVersion: string,
    dest: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<boolean> {
    try {
      const { json } = await this.store.getRaw(minecraftVersion);
      const url = json.downloads?.client_mappings?.url;
      if (!url) return false;
      const mirror = await this.getMirrorConfig();
      // BMCLAPI serves piston-data objects under the same path.
      const viaMirror = clientJarMirrorUrls(minecraftVersion, mirror).map((u) =>
        u.replace(/\/version\/[^/]+\/client$/, "") + new URL(url).pathname);
      const official = urlCandidates(url, mirror);
      const urls = mirror.mode === "bmclapi" || mirror.mode === "custom" ? [...viaMirror, ...official] : [...official, ...viaMirror];
      return (await this.downloadFirstTo([...new Set(urls)], dest, onProgress)) === null;
    } catch (err) {
      this.logger.debug({ err }, "client mappings prefetch failed");
      return false;
    }
  }

  private async pickJava(minecraftVersion: string): Promise<string> {
    let required = 17;
    try {
      const { json } = await this.store.getRaw(minecraftVersion);
      required = Math.max(required, json.javaVersion?.majorVersion ?? 0);
    } catch {
      /* metadata unavailable; 17 runs most installers */
    }
    try {
      const runtimes = await this.javaManager.detectAll();
      return this.javaManager.selectForRequirement(runtimes, required).path;
    } catch (err) {
      if (err instanceof JavaRuntimeNotFoundError) throw err;
      throw new JavaRuntimeNotFoundError("A Java runtime is required to run the loader installer");
    }
  }

  /**
   * Tries each URL in order until one succeeds, writing the stream to `dest`.
   * Returns `null` on success, or the last error if every candidate failed.
   */
  private async downloadFirstTo(
    urls: string[],
    dest: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<unknown> {
    let lastErr: unknown;
    for (const url of urls) {
      try {
        await this.streamToFile(url, dest, onProgress);
        return null;
      } catch (err) {
        lastErr = err;
        this.logger.debug({ url, err }, "download candidate failed");
      }
    }
    return lastErr;
  }

  /** Newly created versions dir entries that match this loader's id. */
  private discoverInstalledVersion(before: Set<string>): string | null {
    const after = safeReaddirSet(this.config.versionsDir);
    const candidates = [...after]
      .filter((v) => !before.has(v) && v.toLowerCase().includes(this.id.toLowerCase()))
      .sort((a, b) => b.length - a.length);
    return candidates[0] ?? null;
  }

  async uninstall(versionId: string): Promise<void> {
    const file = this.store.localVersionPath(versionId);
    if (!file) throw new AppError("LOADER_INSTALL_FAILED", `Invalid version id '${versionId}'`);
    const dir = path.dirname(file);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  async validate(versionId: string): Promise<boolean> {
    const file = this.store.localVersionPath(versionId);
    if (file === null || !fs.existsSync(file)) return false;

    // Verify the version JSON is non-empty and contains required fields
    try {
      const content = fs.readFileSync(file, "utf8");
      if (content.length < 10) return false; // Suspiciously small
      const json = JSON.parse(content);
      if (!json.id || typeof json.id !== "string") return false;
      // Must have either inheritsFrom (mod loader) or downloads.client (vanilla)
      if (!json.inheritsFrom && !json.downloads?.client) return false;
      return true;
    } catch {
      return false;
    }
  }

  private async download(
    url: string,
    dest: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<void> {
    const mirror = await this.getMirrorConfig();
    const candidates = withNeoForgeMirror(urlCandidates(url, mirror));

    let lastError: unknown;
    for (const candidate of candidates) {
      try {
        await this.streamToFile(candidate, dest, onProgress);
        return;
      } catch (err) {
        lastError = err;
        this.logger.debug({ url: candidate, err }, "installer mirror candidate failed");
      }
    }
    throw lastError instanceof Error ? lastError : new NotFoundError(`Installer at ${url}`);
  }

  private async streamToFile(
    url: string,
    dest: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<void> {
    // Give up on an unresponsive host quickly when a fallback may exist.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    const res = await this.http.openStream(url, { signal: controller.signal }).finally(() => clearTimeout(timer));

    if (res.status !== 200) {
      discard(res.stream);
      throw new NotFoundError(`Installer at ${url}`);
    }
    const total = res.contentLength ?? 0;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const part = `${dest}.${process.hrtime.bigint()}.part`;
    let downloaded = 0;
    const stall = setTimeout(() => controller.abort(), 30_000);
    res.stream.on("data", (chunk: Buffer) => {
      stall.refresh();
      downloaded += chunk.length;
      onProgress?.(downloaded, total);
    });
    try {
      await pipeline(res.stream, fs.createWriteStream(part), { signal: controller.signal });
      fs.renameSync(part, dest);
    } catch (err) {
      await fs.promises.rm(part, { force: true, maxRetries: 3 }).catch(() => undefined);
      throw err;
    } finally {
      clearTimeout(stall);
    }
  }
}

export class ForgeAdapter extends InstallerAdapter {
  readonly id = "forge" as const;
  readonly displayName = "Forge";

  installerUrl(minecraftVersion: string, loaderVersion: string): string {
    const full = loaderVersion.includes("-")
      ? loaderVersion
      : `${minecraftVersion}-${loaderVersion}`;
    return `https://maven.minecraftforge.net/net/minecraftforge/forge/${full}/forge-${full}-installer.jar`;
  }

  versionId(minecraftVersion: string, loaderVersion: string): string {
    const full = loaderVersion.includes("-") ? loaderVersion : `${minecraftVersion}-${loaderVersion}`;
    return `forge-${full}`;
  }

  versionIdCandidates(minecraftVersion: string, loaderVersion: string): string[] {
    // Forge changed its version-id scheme over time:
    //   classic (<=1.12.2): <mc>-forge<mc>-<build>   e.g. 1.12-forge1.12-14.21.1.2443
    //   legacy  (1.13..1.21.1): forge-<mc>-<build>
    //   modern  (1.21.3+): <mc>-forge-<build>
    const build = loaderVersion.includes("-")
      ? loaderVersion.slice(loaderVersion.indexOf("-") + 1)
      : loaderVersion;
    return [
      `${minecraftVersion}-forge${minecraftVersion}-${build}`,
      `${minecraftVersion}-forge-${build}`,
      `forge-${minecraftVersion}-${build}`,
    ];
  }

  protected async fetchVersionList(minecraftVersion: string): Promise<Array<{ version: string }>> {
    interface Promotions {
      promos?: Record<string, string>;
    }
    const data = await this.http.getJson<Promotions>(
      "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json",
    );
    const promos = data.promos ?? {};
    const out: Array<{ version: string }> = [];
    const suffixes = ["latest", "recommended"];
    for (const suffix of suffixes) {
      const v = promos[`${minecraftVersion}-${suffix}`];
      if (v && !out.some((o) => o.version === v)) out.push({ version: v });
    }
    return out;
  }
}

export class NeoForgeAdapter extends InstallerAdapter {
  readonly id = "neoforge" as const;
  readonly displayName = "NeoForge";

  installerUrl(minecraftVersion: string, loaderVersion: string): string {
    if (minecraftVersion === "1.20.1") {
      const full = `1.20.1-${loaderVersion.replace(/^1\.20\.1-/, "")}`;
      return `${NEOFORGE_MAVEN}net/neoforged/forge/${full}/forge-${full}-installer.jar`;
    }
    return `${NEOFORGE_MAVEN}net/neoforged/neoforge/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`;
  }

  versionId(_minecraftVersion: string, loaderVersion: string): string {
    return `neoforge-${loaderVersion}`;
  }

  versionIdCandidates(minecraftVersion: string, loaderVersion: string): string[] {
    if (minecraftVersion === "1.20.1") {
      const build = loaderVersion.replace(/^1\.20\.1-/, "");
      return [`1.20.1-forge-${build}`, `neoforge-${build}`];
    }
    return [`neoforge-${loaderVersion}`];
  }

  protected async fetchVersionList(minecraftVersion: string): Promise<Array<{ version: string; stable: boolean }>> {
    const artifact = minecraftVersion === "1.20.1" ? "forge" : "neoforge";
    const mirror = await this.getMirrorConfig();
    const official = () => this.fetchOfficialList(artifact);
    const cdn = () => this.fetchMetadataList(`${NEOFORGE_CDN}net/neoforged/${artifact}/maven-metadata.xml`);
    const base = mirror.mode === "custom" && mirror.customBase ? mirror.customBase.replace(/\/+$/, "") : BMCLAPI_BASE;
    const bmcl = () => this.fetchBmclList(base, minecraftVersion);
    const sources =
      mirror.mode === "official" ? [official, cdn]
        : mirror.mode === "auto" ? [official, cdn, bmcl]
          : [bmcl, official, cdn];

    let lastError: unknown;
    for (const source of sources) {
      try {
        return selectNeoForgeVersions(await source(), minecraftVersion).map((v) => ({ version: v.id, stable: v.stable }));
      } catch (err) {
        lastError = err;
        this.logger.debug({ err, minecraftVersion }, "neoforge version source failed");
      }
    }
    throw lastError instanceof Error ? lastError : new AppError("LOADER_INSTALL_FAILED", "Unable to load NeoForge versions");
  }

  private async fetchListText(url: string): Promise<string> {
    const res = await this.http.openStream(url, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
    if (res.status !== 200) {
      discard(res.stream);
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.stream) {
      size += (chunk as Buffer).length;
      if (size > 16 * 1024 * 1024) {
        discard(res.stream);
        throw new Error(`Response too large for ${url}`);
      }
      chunks.push(Buffer.from(chunk as Buffer));
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  private async fetchOfficialList(artifact: string): Promise<string[]> {
    const body = JSON.parse(await this.fetchListText(`https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/${artifact}`)) as { versions?: unknown };
    if (!Array.isArray(body.versions)) throw new Error("Unexpected NeoForge version list");
    return body.versions.filter((v): v is string => typeof v === "string");
  }

  private async fetchMetadataList(url: string): Promise<string[]> {
    const versions = parseMavenMetadataVersions(await this.fetchListText(url));
    if (versions.length === 0) throw new Error(`Empty maven metadata at ${url}`);
    return versions;
  }

  private async fetchBmclList(base: string, minecraftVersion: string): Promise<string[]> {
    const body: unknown = JSON.parse(await this.fetchListText(`${base}/neoforge/list/${encodeURIComponent(minecraftVersion)}`));
    if (!Array.isArray(body)) throw new Error("Unexpected BMCLAPI NeoForge list");
    return body.map((e: { version?: unknown }) => e?.version).filter((v): v is string => typeof v === "string");
  }
}


