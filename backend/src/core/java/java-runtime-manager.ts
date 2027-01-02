import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { JavaRuntimeNotFoundError } from "../../errors/index.js";
import {
  guessVendorFromPath,
  parseJavaArch,
  parseJavaVersionOutput,
} from "./java-version-parser.js";
import {
  JAVA_REGISTRY_VALUE_NAMES,
  buildStandardJavaLocations,
  buildWindowsJavaRegistryQueries,
  cleanCandidatePath,
  deepScanRootsForPlatform,
  hasIkvmMarker,
  isExcludedJavaCandidatePath,
  lookupEnvCaseInsensitive,
  queryRegistrySzValues,
  readWindowsRegistryEnvironment,
  realPathKey,
  shouldPruneDeepScanDir,
  walkForJavaExecutables,
} from "./java-discovery.js";

export interface JavaRuntime {
  path: string;
  majorVersion: number;
  architecture: string;
  versionString?: string;
  vendor?: string;
  source: "system" | "managed" | "explicit";
  /** False when a saved manual path failed its most recent probe. */
  available?: boolean;
}

export interface JavaScanOptions {
  /** Walk all mounted drives / filesystem roots (slow, opt-in). */
  deep?: boolean;
}

export interface JavaScanSourceCounts {
  env: number;
  path: number;
  wellKnown: number;
  registry: number;
  managed: number;
  deep: number;
}

export interface JavaScanStats {
  candidates: number;
  unique: number;
  probed: number;
  cached: number;
  failed: number;
  durationMs: number;
  deep: boolean;
  sources: JavaScanSourceCounts;
  dirsScanned?: number;
  deepScanTimedOut?: boolean;
}

export interface JavaDetectionResult {
  runtimes: JavaRuntime[];
  stats: JavaScanStats;
}

const PROBE_TIMEOUT_MS = 15_000;
const PROBE_CONCURRENCY = 6;
const DEEP_SCAN_MAX_DEPTH = 8;
const DEEP_SCAN_MAX_DIRS = 40_000;
const DEEP_SCAN_TIME_BUDGET_MS = 20_000;
const PROBE_CACHE_VERSION = 1;
const PROBE_CACHE_MAX_ENTRIES = 256;

interface ProbeCacheEntry {
  mtimeMs: number;
  size: number;
  runtime: JavaRuntime;
}

interface ProbeStats {
  probed: number;
  cached: number;
  failed: number;
}

function execCapture(bin: string, args: string[]): Promise<{ stdout: string; stderr: string; ok: boolean }> {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      { timeout: PROBE_TIMEOUT_MS, windowsHide: true, encoding: "utf8", maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        // `java -version` writes to stderr by design and still exits 0.
        resolve({ stdout: stdout ?? "", stderr: stderr ?? "", ok: err === null });
      },
    );
  });
}

/** Runs `worker` over `items` with at most `limit` in flight, preserving order. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runWorker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]!);
    }
  };
  const workerCount = Math.min(Math.max(1, limit), Math.max(1, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

function isProbeCacheEntry(raw: unknown): raw is ProbeCacheEntry {
  if (typeof raw !== "object" || raw === null) return false;
  const entry = raw as Record<string, unknown>;
  if (typeof entry["mtimeMs"] !== "number" || typeof entry["size"] !== "number") return false;
  const runtimeRaw = entry["runtime"];
  if (typeof runtimeRaw !== "object" || runtimeRaw === null) return false;
  const runtime = runtimeRaw as Record<string, unknown>;
  return (
    typeof runtime["path"] === "string" &&
    typeof runtime["majorVersion"] === "number" &&
    typeof runtime["architecture"] === "string" &&
    (runtime["source"] === "system" || runtime["source"] === "managed" || runtime["source"] === "explicit")
  );
}

/**
 * Discovers and probes Java runtimes. Discovery mirrors HMCL / PrismLauncher:
 *   JAVA_HOME / JDK_HOME / HMCL_JRES / launcher *_JAVA_PATHS env vars
 *   PATH lookup (where/which), excluding Oracle's javapath shim
 *   well-known vendor install locations per OS (user dirs, SDKMAN, asdf,
 *   IntelliJ .jdks, Gradle toolchains, Mojang runtimes, Prism/MultiMC, …)
 *   Windows registry: persisted env + per-vendor JavaHome/Path values (64/32-bit)
 *   launcher-managed runtimes under <data>/runtimes/
 *   optional deep full-disk walk (`deep: true`)
 * Probe results are cached by real path + mtime + size so repeat scans are cheap.
 */
export class JavaRuntimeManager {
  private readonly probeCache = new Map<string, ProbeCacheEntry>();
  private probeCacheLoaded = false;

  constructor(
    private readonly config: AppConfig,
    private readonly logger: Logger,
  ) {}

  async detectAll(): Promise<JavaRuntime[]> {
    return (await this.detectAllDetailed()).runtimes;
  }

  async detectAllDetailed(options: JavaScanOptions = {}): Promise<JavaDetectionResult> {
    const startedAt = Date.now();
    const candidates = new Set<string>();
    const sources: JavaScanSourceCounts = { env: 0, path: 0, wellKnown: 0, registry: 0, managed: 0, deep: 0 };
    const probeStats: ProbeStats = { probed: 0, cached: 0, failed: 0 };
    const mark = (key: keyof JavaScanSourceCounts): void => {
      sources[key] += candidates.size - before;
      before = candidates.size;
    };
    let before = candidates.size;

    this.addFromEnv(candidates);
    mark("env");
    await this.addFromPathLookup(candidates);
    mark("path");
    await this.addWellKnownLocations(candidates);
    mark("wellKnown");
    await this.addFromWinRegistry(candidates);
    mark("registry");
    await this.addManagedRuntimes(candidates);
    mark("managed");

    let deepDirsScanned: number | undefined;
    let deepScanTimedOut: boolean | undefined;
    if (options.deep === true) {
      const deepResult = await this.addDeepScanCandidates(candidates);
      deepDirsScanned = deepResult.dirsVisited;
      deepScanTimedOut = deepResult.timedOut;
      mark("deep");
    }

    const results = await mapWithConcurrency([...candidates], PROBE_CONCURRENCY, (candidate) =>
      this.probeCandidate(candidate, probeStats),
    );
    const byRealPath = new Map<string, JavaRuntime>();
    for (const rt of results) {
      if (rt === null) continue;
      byRealPath.set(realPathKey(rt.path), rt);
    }
    const unique = [...byRealPath.values()].sort(
      (a, b) => b.majorVersion - a.majorVersion || a.path.localeCompare(b.path),
    );
    this.persistProbeCache();

    const stats: JavaScanStats = {
      candidates: candidates.size,
      unique: unique.length,
      probed: probeStats.probed,
      cached: probeStats.cached,
      failed: probeStats.failed,
      durationMs: Date.now() - startedAt,
      deep: options.deep === true,
      sources,
      ...(deepDirsScanned !== undefined ? { dirsScanned: deepDirsScanned } : {}),
      ...(deepScanTimedOut !== undefined ? { deepScanTimedOut } : {}),
    };
    this.logger.debug({ count: unique.length, stats }, "java runtimes detected");
    return { runtimes: unique, stats };
  }

  /** Probes one explicit binary path (e.g. instance override). */
  async probeExplicitPath(executableOrHome: string): Promise<JavaRuntime> {
    const bin = await this.resolveExecutable(executableOrHome);
    const probed = await this.probe(bin);
    if (!probed) throw new JavaRuntimeNotFoundError(`'${executableOrHome}' is not a working Java runtime`);
    return { ...probed, source: "explicit" as const };
  }

  /**
   * Chooses the best runtime for a required major version.
   * Preference: exact match > closest higher version.
   */
  selectForRequirement(available: JavaRuntime[], requiredMajor: number | undefined): JavaRuntime {
    available = available.filter((rt) => rt.available !== false);
    if (available.length === 0) {
      throw new JavaRuntimeNotFoundError("No Java runtime detected on this system");
    }
    if (requiredMajor === undefined) {
      const newest = available.reduce((best, rt) => (rt.majorVersion > best.majorVersion ? rt : best));
      return newest;
    }
    const exact = available.filter((r) => r.majorVersion === requiredMajor);
    if (exact.length > 0) {
      return exact.reduce((best, rt) => (rt.majorVersion > best.majorVersion ? rt : best));
    }
    const higher = available.filter((r) => r.majorVersion > requiredMajor).sort((a, b) => a.majorVersion - b.majorVersion);
    if (higher.length > 0) return higher[0]!;
    throw new JavaRuntimeNotFoundError(
      `No Java ${requiredMajor} available. Found: ${available.map((r) => r.majorVersion).join(", ")}`,
    );
  }

  /**
   * Compatibility fallback used when the version JSON has no javaVersion block.
   * Canonical Minecraft versions are "M.m.p" ("1.20.4" -> major 1, minor 20);
   * the leading major is always 1 for modern releases, so the minor segment
   * drives the Java requirement.
   */
  fallbackMajorFor(versionId: string): number {
    const m = /^(\d+)\.(\d+)/.exec(versionId);
    if (!m) return 8; // pre-1.x era ("a1.2.5", "b1.7.3", "c0.30")
    const major = Number.parseInt(m[1]!, 10);
    const minor = Number.parseInt(m[2]!, 10);

    // Mojang's official Java requirements (fallback only; the version JSON's
    // `javaVersion` block normally carries the authoritative value).
    if (major >= 2) return 21;
    if (minor >= 21) return 21; // 1.21+
    if (minor === 20) {
      const patch = Number.parseInt(versionId.split(".")[2] ?? "0", 10);
      return patch >= 5 ? 21 : 17;
    }
    if (minor >= 18) return 17; // 1.18 - 1.19.x
    if (minor >= 17) return 16; // 1.17.x
    return 8; // 1.16 and earlier
  }

  private addFromEnv(candidates: Set<string>): void {
    for (const varName of ["JAVA_HOME", "JDK_HOME"]) {
      const home = lookupEnvCaseInsensitive(process.env, varName);
      if (!home) continue;
      const clean = cleanCandidatePath(home);
      if (clean && fs.existsSync(clean) && !isExcludedJavaCandidatePath(clean)) candidates.add(clean);
    }
    // HMCL supports HMCL_JRES (list of extra Java homes/binaries). Prism/MultiMC
    // support *_JAVA_PATHS with platform path separators; JAVA_PATHS is a common
    // convention too.
    for (const varName of [
      "HMCL_JRES",
      "JAVA_PATHS",
      "PRISMLANCHER_JAVA_PATHS",
      "PRISM_JAVA_PATHS",
      "MULTIMC_JAVA_PATHS",
    ]) {
      const raw = lookupEnvCaseInsensitive(process.env, varName);
      if (!raw) continue;
      for (const segment of raw.split(path.delimiter)) {
        const clean = cleanCandidatePath(segment);
        if (clean && fs.existsSync(clean) && !isExcludedJavaCandidatePath(clean)) candidates.add(clean);
      }
    }
  }

  private async addFromPathLookup(candidates: Set<string>): Promise<void> {
    const cmd =
      process.platform === "win32" ? ["where.exe", "java"] : ["which", "-a", "java"];
    const result = await new Promise<string>((resolve) => {
      execFile(cmd[0]!, cmd.slice(1), { timeout: 5000, windowsHide: true }, (err, stdout) => {
        resolve(err ? "" : (stdout ?? ""));
      });
    });
    for (const line of result.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || isExcludedJavaCandidatePath(trimmed)) continue;
      // Oracle's javapath entries are symlinks to the shim; skip if the path
      // resolves into the excluded Oracle shim directory.
      if (fs.existsSync(trimmed) && !isExcludedJavaCandidatePath(realPathKey(trimmed))) {
        candidates.add(trimmed);
      }
    }
  }

  private async addWellKnownLocations(candidates: Set<string>): Promise<void> {
    const locations = buildStandardJavaLocations(process.platform, process.env, os.homedir());
    for (const exe of locations.executables) {
      if (isExcludedJavaCandidatePath(exe)) continue;
      if (fs.existsSync(exe)) candidates.add(exe);
    }
    for (const group of locations.groups) {
      const found = await walkForJavaExecutables(group.roots, {
        maxDepth: group.maxDepth,
        followSymlinks: group.followSymlinks ?? false,
        maxDirs: 8_000,
        timeBudgetMs: 5_000,
      });
      for (const exe of found.executables) {
        if (!isExcludedJavaCandidatePath(exe)) candidates.add(exe);
      }
    }
  }

  private async addManagedRuntimes(candidates: Set<string>): Promise<void> {
    const found = await walkForJavaExecutables([this.config.runtimesDir], {
      maxDepth: 6,
      followSymlinks: true,
      maxDirs: 2_000,
      timeBudgetMs: 3_000,
    });
    for (const exe of found.executables) candidates.add(exe);
  }

  private async addDeepScanCandidates(
    candidates: Set<string>,
  ): Promise<{ dirsVisited: number; timedOut: boolean }> {
    const roots = deepScanRootsForPlatform();
    const found = await walkForJavaExecutables(roots, {
      maxDepth: DEEP_SCAN_MAX_DEPTH,
      followSymlinks: false,
      maxDirs: DEEP_SCAN_MAX_DIRS,
      timeBudgetMs: DEEP_SCAN_TIME_BUDGET_MS,
      prune: (dirPath, name) => shouldPruneDeepScanDir(process.platform, dirPath, name),
    });
    for (const exe of found.executables) {
      if (!isExcludedJavaCandidatePath(exe)) candidates.add(exe);
    }
    this.logger.debug(
      { dirsVisited: found.dirsVisited, found: found.executables.length, timedOut: found.timedOut },
      "java deep scan finished",
    );
    return { dirsVisited: found.dirsVisited, timedOut: found.timedOut };
  }

  /**
   * On Windows, reads persisted JAVA_HOME / JDK_HOME / PATH and per-vendor
   * installer registry keys. Node's `process.env` is snapshotted when the
   * process boots, so an environment change made in System Properties after the
   * backend started is invisible to `addFromEnv`; querying the registry at
   * detection time picks those up on the next probe without a restart.
   */
  private async addFromWinRegistry(candidates: Set<string>): Promise<void> {
    if (process.platform !== "win32") return;
    let registryEnv: Record<string, string> = {};
    try {
      registryEnv = await readWindowsRegistryEnvironment();
    } catch {
      this.logger.debug({}, "failed to read java env from Windows registry");
    }
    const mergedEnv: Record<string, string | undefined> = { ...process.env, ...registryEnv };

    for (const varName of ["JAVA_HOME", "JDK_HOME", "JAVA_HOME_x64", "JAVA_HOME_x86"]) {
      const raw = lookupEnvCaseInsensitive(registryEnv, varName) ?? lookupEnvCaseInsensitive(process.env, varName);
      const clean = raw ? cleanCandidatePath(raw, mergedEnv) : null;
      if (clean && fs.existsSync(clean) && !isExcludedJavaCandidatePath(clean)) candidates.add(clean);
    }
    for (const varName of [
      "HMCL_JRES",
      "JAVA_PATHS",
      "PRISMLANCHER_JAVA_PATHS",
      "PRISM_JAVA_PATHS",
      "MULTIMC_JAVA_PATHS",
    ]) {
      const raw = lookupEnvCaseInsensitive(registryEnv, varName);
      if (!raw) continue;
      for (const segment of raw.split(";")) {
        const clean = cleanCandidatePath(segment, mergedEnv);
        if (clean && fs.existsSync(clean) && !isExcludedJavaCandidatePath(clean)) candidates.add(clean);
      }
    }

    const pathVar = registryEnv["Path"] ?? registryEnv["PATH"] ?? lookupEnvCaseInsensitive(registryEnv, "Path") ?? "";
    for (const segment of pathVar.split(";")) {
      const clean = cleanCandidatePath(segment, mergedEnv);
      if (!clean) continue;
      const javaExe = path.join(clean, "java.exe");
      if (fs.existsSync(javaExe) && !isExcludedJavaCandidatePath(javaExe)) candidates.add(javaExe);
    }

    const queries = buildWindowsJavaRegistryQueries();
    const results = await mapWithConcurrency(queries, PROBE_CONCURRENCY, (query) =>
      queryRegistrySzValues(query.keyPath, query.view),
    );
    for (const entries of results) {
      for (const [name, rawValue] of entries) {
        if (!JAVA_REGISTRY_VALUE_NAMES.has(name.toLowerCase())) continue;
        const cleaned = cleanCandidatePath(rawValue, mergedEnv);
        if (!cleaned) continue;
        const pieces = cleaned.includes(";") ? cleaned.split(";") : [cleaned];
        for (const piece of pieces) {
          const value = cleanCandidatePath(piece, mergedEnv);
          if (!value || isExcludedJavaCandidatePath(value)) continue;
          if (fs.existsSync(value)) candidates.add(value);
        }
      }
    }
  }

  private async probeCandidate(candidate: string, stats: ProbeStats): Promise<JavaRuntime | null> {
    try {
      if (isExcludedJavaCandidatePath(candidate)) return null;
      const bin = await this.resolveExecutable(candidate);
      if (isExcludedJavaCandidatePath(bin) || hasIkvmMarker(bin)) return null;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(bin);
      } catch {
        stats.failed += 1;
        return null;
      }
      if (!stat.isFile()) {
        stats.failed += 1;
        return null;
      }

      this.loadProbeCache();
      const cacheKey = realPathKey(bin);
      const cached = this.probeCache.get(cacheKey);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        stats.cached += 1;
        return { ...cached.runtime, path: bin };
      }

      const probed = await this.probe(bin);
      if (!probed) {
        stats.failed += 1;
        return null;
      }
      stats.probed += 1;
      this.probeCache.delete(cacheKey);
      this.probeCache.set(cacheKey, { mtimeMs: stat.mtimeMs, size: stat.size, runtime: probed });
      while (this.probeCache.size > PROBE_CACHE_MAX_ENTRIES) {
        const oldest = this.probeCache.keys().next();
        if (oldest.done) break;
        this.probeCache.delete(oldest.value);
      }
      return probed;
    } catch (err) {
      stats.failed += 1;
      this.logger.debug({ err, candidate }, "java probe failed");
      return null;
    }
  }

  private async probe(bin: string): Promise<JavaRuntime | null> {
    const versionRes = await execCapture(bin, ["-version"]);
    if (!versionRes.ok) return null;
    const combined = `${versionRes.stdout}\n${versionRes.stderr}`;
    const parsedVersion = parseJavaVersionOutput(combined);
    if (!parsedVersion || parsedVersion.majorVersion <= 0) return null;

    let architecture = process.arch === "ia32" ? "x86" : process.arch === "x64" ? "x86_64" : process.arch;
    try {
      const settingsRes = await execCapture(bin, ["-XshowSettings:properties", "-version"]);
      const arch = parseJavaArch(`${settingsRes.stdout}\n${settingsRes.stderr}`);
      if (arch) architecture = arch;
    } catch {
      /* keep default arch */
    }

    const vendor = guessVendorFromPath(bin);
    const managedRoot = path.resolve(this.config.runtimesDir);
    const resolved = path.resolve(bin);
    const managed = process.platform === "win32"
      ? resolved.toLowerCase().startsWith(managedRoot.toLowerCase())
      : resolved.startsWith(managedRoot);
    return {
      path: bin,
      majorVersion: parsedVersion.majorVersion,
      architecture,
      versionString: parsedVersion.versionString,
      ...(vendor !== null ? { vendor } : {}),
      source: managed ? "managed" : "system",
    };
  }

  private async resolveExecutable(input: string): Promise<string> {
    const binName = process.platform === "win32" ? "java.exe" : "java";

    // Direct executable?
    const directStat = await statOrNull(input);
    if (directStat?.isFile()) return path.resolve(input);

    // Home directory with bin/java?
    const inBin = path.join(input, "bin", binName);
    const inBinStat = await statOrNull(inBin);
    if (inBinStat?.isFile()) return path.resolve(inBin);

    // macOS Contents/Home?
    const macBin = path.join(input, "Contents", "Home", "bin", binName);
    const macStat = await statOrNull(macBin);
    if (macStat?.isFile()) return path.resolve(macBin);

    // On PATH? (bare "java")
    if (!input.includes(path.sep)) {
      return new Promise((resolve, reject) => {
        const cmd = process.platform === "win32" ? "where.exe" : "which";
        execFile(cmd, [input], { timeout: 5000, windowsHide: true }, (err, stdout) => {
          const first = (stdout ?? "").split(/\r?\n/)[0]?.trim();
          if (!err && first && fs.existsSync(first)) resolve(first);
          else reject(new Error(`Cannot resolve java executable from '${input}'`));
        });
      });
    }

    throw new Error(`Cannot resolve java executable from '${input}'`);
  }

  private probeCachePath(): string {
    return path.join(this.config.cacheDir, "java-probe-cache.json");
  }

  private loadProbeCache(): void {
    if (this.probeCacheLoaded) return;
    this.probeCacheLoaded = true;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.probeCachePath(), "utf8")) as unknown;
      if (typeof parsed !== "object" || parsed === null) return;
      const file = parsed as { version?: unknown; entries?: unknown };
      if (file.version !== PROBE_CACHE_VERSION) return;
      if (typeof file.entries !== "object" || file.entries === null || Array.isArray(file.entries)) return;
      for (const [key, rawEntry] of Object.entries(file.entries as Record<string, unknown>)) {
        if (isProbeCacheEntry(rawEntry)) this.probeCache.set(key, rawEntry);
      }
    } catch {
      /* cache absent or unreadable; probe everything fresh */
    }
  }

  private persistProbeCache(): void {
    if (!this.probeCacheLoaded) return;
    const entries: Record<string, ProbeCacheEntry> = {};
    for (const [key, entry] of this.probeCache) entries[key] = entry;
    try {
      const file = this.probeCachePath();
      const body = JSON.stringify({ version: PROBE_CACHE_VERSION, entries });
      try {
        if (fs.readFileSync(file, "utf8") === body) return;
      } catch {
        /* absent or unreadable: write it */
      }
      fs.mkdirSync(this.config.cacheDir, { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, body, "utf8");
      fs.renameSync(tmp, file);
    } catch (err) {
      this.logger.debug({ err }, "failed to persist java probe cache");
    }
  }
}

async function statOrNull(p: string): Promise<fs.Stats | null> {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}
