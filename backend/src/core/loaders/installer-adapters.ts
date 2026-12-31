import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { HttpClient } from "../../infrastructure/http/http-client.js";
import { AppError, JavaRuntimeNotFoundError, NotFoundError } from "../../errors/index.js";
import { VersionMetadataStore } from "../version/version-metadata-store.js";
import { JavaRuntimeManager } from "../java/java-runtime-manager.js";
import { urlCandidates, MirrorConfig, clientJarMirrorUrls } from "../../infrastructure/mirror/mirrors.js";
import { parseMavenName, mavenArtifactPath } from "../libraries/maven.js";
import type { SettingsService } from "../../services/settings-service.js";
import {
  LoaderVersion,
  ModLoaderAdapter,
} from "./mod-loader-adapter.js";

const INSTALL_TIMEOUT_MS = 10 * 60_000;

/**
 * Marker entry that Forge/NeoForge's binary-patcher writes into the client jar
 * when invoked with `--marker`. Forge's `CommonLaunchHandler.getPathFromResource`
 * looks it up inside the SecureModuleClassLoader, so its presence is what makes
 * a patched client legitimate. An on-disk file alone is NOT sufficient.
 */
const FORGE_PATCH_MARKER = ".forge_patched_minecraft";

function runInstaller(javaPath: string, installerJar: string, installDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      javaPath,
      ["-jar", installerJar, "--installClient", installDir],
      { timeout: INSTALL_TIMEOUT_MS, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          reject(new AppError(
            "LOADER_INSTALL_FAILED",
            `Loader installer failed: ${err.message}${stderr ? ` — ${stderr.split("\n").slice(-3).join(" ")}` : ""}`,
          ));
        } else resolve();
      },
    );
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
async function zipContainsEntry(zipPath: string, entryName: string): Promise<boolean> {
  try {
    const { readFileSync } = await import("node:fs");
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(readFileSync(zipPath));
    return zip.getEntry(entryName) !== null;
  } catch {
    return false;
  }
}

/** Reads a zip entry into a buffer. */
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
function execJava(javaPath: string, args: string[]): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    execFile(
      javaPath,
      args,
      { timeout: INSTALL_TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err) => {
        if (err) {
          reject(new AppError(
            "LOADER_INSTALL_FAILED",
            `Loader client patch failed: ${err.message}`,
          ));
        } else resolve();
      },
    );
  });
}

/** Extracts the `Main-Class` entry from a JAR manifest buffer. */
function manifestMainClass(manifest: Buffer): string | null {
  const m = /^Main-Class:\s*(.+)$/m.exec(manifest.toString("utf8"));
  return m ? m[1]!.trim() : null;
}

/** SHA1 of a file, as lowercase hex. */
function sha1File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha1");
    const stream = fs.createReadStream(file);
    stream.on("error", reject);
    stream.on("data", (d) => hash.update(d));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * Installer-based adapter for Forge-family loaders. The official installers
 * run headless via `--installClient` and materialize an inheriting version
 * profile into our shared versions store through a junctioned root.
 *
 * Fallback: when --installClient fails (e.g. network issues in China),
 * we parse the installer JAR as a zip, extract version.json, and save it
 * directly. Libraries are downloaded later by the repair pipeline.
 */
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

  private async getMirrorConfig(): Promise<MirrorConfig> {
    if (this.mirrorSettings) return this.mirrorSettings.getMirrorConfig();
    return { mode: "auto" };
  }

  /** e.g. 1.20.1-47.2.0 */
  abstract installerUrl(minecraftVersion: string, loaderVersion: string): string;
  abstract versionId(minecraftVersion: string, loaderVersion: string): string;
  abstract versionIdCandidates(minecraftVersion: string, loaderVersion: string): string[];

  async getVersions(minecraftVersion: string): Promise<LoaderVersion[]> {
    const entries = await this.fetchVersionList(minecraftVersion);
    return entries.map((e) => ({ id: e.version, stable: true }));
  }

  protected abstract fetchVersionList(minecraftVersion: string): Promise<Array<{ version: string }>>;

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
    try {
      return await this.installViaClient(installerDest, predicted, minecraftVersion, onProgress);
    } catch (err) {
      this.logger.warn(
        { loader: this.id, err },
        "--installClient failed, falling back to installer zip extraction",
      );
      return await this.installViaZipExtraction(installerDest, predicted, minecraftVersion, onProgress);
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
    _minecraftVersion: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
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
    let javaPath: string;
    try {
      const runtimes = await this.javaManager.detectAll();
      const chosen = this.javaManager.selectForRequirement(runtimes, Math.max(17, 0));
      javaPath = chosen.path;
    } catch (err) {
      if (err instanceof JavaRuntimeNotFoundError) throw err;
      throw new JavaRuntimeNotFoundError("A Java runtime is required to run the loader installer");
    }

    // snapshot versions dir so we can detect what the installer actually produced
    const before = safeReaddirSet(this.config.versionsDir);

    this.logger.info({ loader: this.id, versionId: predicted }, "running loader installer (headless)");
    await runInstaller(javaPath, installerDest, root);

    // Forge changed its version-id scheme for newer Minecraft versions
    // (forge-<mc>-<build> -> <mc>-forge-<build>), so discover the real one
    // instead of trusting the predicted id.
    const produced = this.discoverInstalledVersion(before);
    if (produced) {
      // IMPORTANT: The headless --installClient mode in some Forge installers
      // only generates version.json/libraries but does NOT execute the
      // binary-patcher processor that creates the Forge patched client jar.
      // Run the patch step explicitly so the client jar (with the required
      // `.forge_patched_minecraft` marker) exists before we mark the install
      // as validated and ready for launch. Without this, launch preflight
      // fails with "Could not find .forge_patched_minecraft in classloader".
      await this.ensurePatchedClient(produced, onProgress);
      if (await this.validate(produced)) {
        this.logger.info({ loader: this.id, versionId: produced }, "loader installed");
        return produced;
      }
      throw new AppError("LOADER_INSTALL_FAILED", `Installer did not produce a usable '${produced}'`);
    }

    await this.ensurePatchedClient(predicted, onProgress);
    if (!(await this.validate(predicted))) {
      throw new AppError("LOADER_INSTALL_FAILED", `Installer did not produce '${predicted}'`);
    }
    return predicted;
  }

  /**
   * Ensures the loader's patched client jar exists and is marked with the
   * Forge marker entry. Runs the binary-patcher using the installer's
   * install_profile.json when the headless installer didn't produce the jar
   * (newer Forge releases skip the binary patch in --installClient mode).
   */
  private async ensurePatchedClient(
    versionId: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<void> {
    const versionDir = path.join(this.config.versionsDir, versionId);
    const installProfilePath = path.join(versionDir, "install_profile.json");
    if (!fs.existsSync(installProfilePath)) {
      this.logger.debug({ loader: this.id, versionId }, "no install_profile.json; skipping client patch");
      return;
    }
    let installProfile: Record<string, unknown>;
    try {
      installProfile = JSON.parse(fs.readFileSync(installProfilePath, "utf8"));
    } catch {
      this.logger.debug({ loader: this.id, versionId }, "install_profile.json not parseable; skipping");
      return;
    }
    // Detect the Minecraft version either from the id (e.g. "1.21.3-forge-53.1.0")
    // or by looking up inheritsFrom in the version.json.
    const versionFile = path.join(versionDir, `${versionId}.json`);
    let minecraftVersion = versionId;
    try {
      const vj = JSON.parse(fs.readFileSync(versionFile, "utf8"));
      if (typeof vj.inheritsFrom === "string") minecraftVersion = vj.inheritsFrom;
    } catch {
      /* ignore; fall back to id parsing */
      const m = /(\d+\.\d+(?:\.\d+)?)/.exec(versionId);
      if (m) minecraftVersion = m[1]!;
    }
    // Locate client.lzma alongside install_profile (both extracted earlier).
    const clientLzmaPath = path.join(versionDir, "client.lzma");
    if (fs.existsSync(clientLzmaPath)) {
      await this.patchClientJar(installProfile, minecraftVersion, clientLzmaPath, onProgress);
    }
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

    // Save the version JSON to our versions store
    const versionDir = path.join(this.config.versionsDir, actualId);
    fs.mkdirSync(versionDir, { recursive: true });
    const versionFile = path.join(versionDir, `${actualId}.json`);
    fs.writeFileSync(versionFile, JSON.stringify(versionJson, null, 2));

    // Also try to extract install_profile.json for processor information
    let installProfile: Record<string, unknown> | null = null;
    const installProfileBuffer = await readZipEntry(installerDest, "install_profile.json");
    if (installProfileBuffer) {
      try {
        installProfile = JSON.parse(installProfileBuffer.toString("utf8"));
        // Save install_profile.json alongside version.json for potential processor execution
        fs.writeFileSync(
          path.join(versionDir, "install_profile.json"),
          JSON.stringify(installProfile, null, 2),
        );
        this.logger.info({ loader: this.id }, "saved install_profile.json");
      } catch {
        this.logger.warn({ loader: this.id }, "failed to parse install_profile.json (non-fatal)");
      }
    }

    // Try to extract data/client.lzma if present (needed for patching)
    let clientLzmaPath: string | null = null;
    const clientLzmaBuffer = await readZipEntry(installerDest, "data/client.lzma");
    if (clientLzmaBuffer) {
      clientLzmaPath = path.join(versionDir, "client.lzma");
      fs.writeFileSync(clientLzmaPath, clientLzmaBuffer);
      this.logger.info({ loader: this.id }, "extracted data/client.lzma");
    }

    // Forge-family loaders ship the (emptily-URL'd) client jar as a binary
    // patch against the vanilla game body. Generate it so launch can succeed.
    if (installProfile && clientLzmaPath) {
      await this.patchClientJar(installProfile, minecraftVersion, clientLzmaPath, onProgress);
    }

    if (!(await this.validate(actualId))) {
      throw new AppError("LOADER_INSTALL_FAILED", `Failed to extract usable version from installer`);
    }

    this.logger.info({ loader: this.id, versionId: actualId }, "loader installed via zip extraction");
    return actualId;
  }

  /**
   * Produces the loader client jar (`<name>:<version>:client`) that version.json
   * lists with an empty download URL. It is created by binary-patching the
   * vanilla client jar with the `data/client.lzma` delta from the installer,
   * mirroring the installer's client-side processor. The output is placed at
   * its Maven path in the shared library store so the launch classpath picks it
   * up (the resolver already skips empty-URL artifacts).
   */
  private async patchClientJar(
    installProfile: Record<string, unknown>,
    minecraftVersion: string,
    clientLzmaPath: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<void> {
    const processors = (installProfile.processors as Array<Record<string, unknown>> | undefined) ?? [];
    const clientProcessor = processors.find((p) => {
      const sides = p.sides as string[] | undefined;
      return Array.isArray(sides) && sides.includes("client");
    });
    if (!clientProcessor) {
      this.logger.debug({ loader: this.id }, "install_profile has no client processor; skipping binary patch");
      return;
    }

    const data = installProfile.data as Record<string, unknown> | undefined;
    const clientOf = (entry: unknown): string => {
      if (entry && typeof entry === "object" && "client" in entry) {
        const v = (entry as Record<string, unknown>).client;
        if (typeof v === "string") {
          // Some installers wrap scalar tokens in `[ ... ]` and/or `'...'`.
          // Strip surrounding brackets and single quotes, then trim.
          return v
            .replace(/^\[/, "")
            .replace(/\]$/, "")
            .replace(/^'+/, "")
            .replace(/'+$/, "")
            .trim();
        }
      }
      return "";
    };

    const patchedCoord = clientOf(data?.["PATCHED"]);
    const patchedSha = clientOf(data?.["PATCHED_SHA"]);
    if (!patchedCoord) {
      this.logger.debug({ loader: this.id }, "no client patch target found in install_profile");
      return;
    }

    const coords = parseMavenName(patchedCoord);
    if (!coords) return;
    const output = path.join(this.config.librariesDir, mavenArtifactPath(coords));

    // Skip if the output already exists and matches the expected hash.
    if (fs.existsSync(output)) {
      if (patchedSha) {
        try {
          if ((await sha1File(output)) === patchedSha) return;
        } catch {
          // re-patch if the existing file can't be hashed
        }
      } else {
        return;
      }
    }

    // The `--clean` input is the vanilla game body (saved as versions/<mc>/<mc>.jar).
    const cleanJar = path.join(this.config.versionsDir, minecraftVersion, `${minecraftVersion}.jar`);
    if (!fs.existsSync(cleanJar)) {
      this.logger.info({ loader: this.id, cleanJar }, "downloading vanilla client jar for binary patching");
      fs.mkdirSync(path.dirname(cleanJar), { recursive: true });
      const lastErr = await this.downloadFirstTo(clientJarMirrorUrls(minecraftVersion, await this.getMirrorConfig()), cleanJar, onProgress);
      if (lastErr !== null) {
        throw lastErr instanceof Error ? lastErr : new NotFoundError(`Vanilla client jar '${minecraftVersion}'`);
      }
    }

    // Ensure the binarypatcher toolchain (processor jar + classpath deps) is present.
    const jarName = typeof clientProcessor.jar === "string" ? clientProcessor.jar : "";
    const classpathNames = (clientProcessor.classpath as string[] | undefined) ?? [];
    const depDest: string[] = [];
    for (const name of jarName ? [jarName, ...classpathNames] : classpathNames) {
      depDest.push(await this.downloadMavenJar(name, onProgress));
    }
    const toolJar = depDest[0];
    if (!toolJar) {
      throw new AppError("LOADER_INSTALL_FAILED", "Binary patcher jar not resolvable from install_profile");
    }
    const classpath = depDest.join(path.delimiter);

    // Resolve the tool's main class from its manifest (fall back to a known default).
    const manifestBuf = await readZipEntry(toolJar, "META-INF/MANIFEST.MF");
    const mainClass =
      (manifestBuf ? manifestMainClass(manifestBuf) : null) ??
      "net.minecraftforge.binarypatcher.ConsoleTool";

    const javaPath = await this.pickJava();
    const args = [
      "-cp",
      classpath,
      mainClass,
      "--clean",
      cleanJar,
      "--output",
      output,
      "--apply",
      clientLzmaPath,
      "--data",
      "--unpatched",
      "--store",
      "--marker",
      FORGE_PATCH_MARKER,
    ];
    fs.mkdirSync(path.dirname(output), { recursive: true });
    this.logger.info(
      { loader: this.id, output, lzma: clientLzmaPath },
      "binary-patching loader client jar from vanilla game body",
    );
    await execJava(javaPath, args);

    if (!fs.existsSync(output)) {
      throw new AppError("LOADER_INSTALL_FAILED", "Binary patching did not produce a client jar");
    }
    if (patchedSha) {
      const actual = await sha1File(output);
      if (actual !== patchedSha) {
        throw new AppError(
          "LOADER_INSTALL_FAILED",
          `Patched client jar SHA1 mismatch: expected ${patchedSha}, got ${actual}`,
        );
      }
    }
    // The whole point of the patch: Forge's SecureModuleClassLoader must be able
    // to find the marker resource inside this jar. Verify it now so we never
    // record a "successful" install that cannot actually boot.
    if (!(await zipContainsEntry(output, FORGE_PATCH_MARKER))) {
      throw new AppError(
        "FORGE_PATCH_FAILED",
        `Loader client patch produced no '${FORGE_PATCH_MARKER}' marker inside the jar`,
      );
    }
    this.logger.info(
      { loader: this.id, output },
      `loader client jar generated (marker '${FORGE_PATCH_MARKER}' present)`,
    );
  }

  /** Picks an installed Java runtime capable of running loader tooling. */
  private async pickJava(): Promise<string> {
    try {
      const runtimes = await this.javaManager.detectAll();
      const chosen = this.javaManager.selectForRequirement(runtimes, 17);
      return chosen.path;
    } catch (err) {
      if (err instanceof JavaRuntimeNotFoundError) throw err;
      throw new JavaRuntimeNotFoundError("A Java runtime is required to patch the loader client jar");
    }
  }

  /** Downloads a maven artifact into the shared library store (mirror-aware). */
  private async downloadMavenJar(
    mavenName: string,
    onProgress?: (downloadedBytes: number, totalBytes: number) => void,
  ): Promise<string> {
    const coords = parseMavenName(mavenName);
    if (!coords) {
      throw new AppError("LOADER_INSTALL_FAILED", `Invalid maven coordinate '${mavenName}'`);
    }
    const relPath = mavenArtifactPath(coords);
    const dest = path.join(this.config.librariesDir, relPath);
    if (fs.existsSync(dest)) return dest;
    const mirror = await this.getMirrorConfig();
    const canonical = `https://maven.minecraftforge.net/${relPath}`;
    const lastErr = await this.downloadFirstTo(urlCandidates(canonical, mirror), dest, onProgress);
    if (lastErr !== null) {
      throw lastErr instanceof Error ? lastErr : new NotFoundError(mavenName);
    }
    return dest;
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
    const candidates = urlCandidates(url, mirror);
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
    const res = await this.http.openStream(url);
    if (res.status !== 200) {
      res.stream.destroy();
      throw new NotFoundError(`Installer at ${url}`);
    }
    const total = res.contentLength ?? 0;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await new Promise<void>((resolve, reject) => {
      const out = fs.createWriteStream(dest);
      let downloaded = 0;
      out.on("error", reject);
      res.stream.on("error", reject);
      res.stream.on("data", (chunk: Buffer) => {
        downloaded += chunk.length;
        onProgress?.(downloaded, total);
      });
      out.on("finish", () => resolve());
      res.stream.pipe(out);
    });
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

  installerUrl(_minecraftVersion: string, loaderVersion: string): string {
    return `https://maven.neoforged.net/releases/net/neoforged/neoforge/${loaderVersion}/neoforge-${loaderVersion}-installer.jar`;
  }

  versionId(_minecraftVersion: string, loaderVersion: string): string {
    return `neoforge-${loaderVersion}`;
  }

  versionIdCandidates(_minecraftVersion: string, loaderVersion: string): string[] {
    return [`neoforge-${loaderVersion}`];
  }

  protected async fetchVersionList(minecraftVersion: string): Promise<Array<{ version: string }>> {
    const xml = await this.http.getJson<unknown>(
      `https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge?filter=${encodeURIComponent(minecraftVersion)}`,
    );
    if (xml && typeof xml === "object" && "versions" in xml) {
      const versions = (xml as { versions: unknown }).versions;
      if (Array.isArray(versions)) {
        return versions.filter((v): v is string => typeof v === "string").map((v) => ({ version: v }));
      }
    }
    return [];
  }
}
