import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";

/** Registry value names that store a Java installation directory. */
const JAVA_REGISTRY_VALUE_NAMES = new Set([
  "javahome",
  "installationpath",
  "path",
  "jre_home",
  "jdk_home",
  "home",
]);

/**
 * Registry keys used by JDK installers (Oracle, Adoptium, AdoptOpenJDK, Azul,
 * BellSoft, Microsoft, IBM Semeru, Amazon Corretto, Eclipse Foundation).
 * Values live in version subkeys (and sometimes nested `hotspot\\MSI` /
 * `openj9\\MSI` subkeys), so every key is queried recursively. These mirror
 * the registry lookups in PrismLauncher's JavaUtils.cpp and HMCL's
 * JavaManager.java.
 */
export const WINDOWS_JAVA_REGISTRY_SUBKEYS: readonly string[] = [
  "SOFTWARE\\JavaSoft\\Java Runtime Environment",
  "SOFTWARE\\JavaSoft\\Java Development Kit",
  "SOFTWARE\\JavaSoft\\JRE",
  "SOFTWARE\\JavaSoft\\JDK",
  "SOFTWARE\\AdoptOpenJDK\\JRE",
  "SOFTWARE\\AdoptOpenJDK\\JDK",
  "SOFTWARE\\Eclipse Foundation\\JRE",
  "SOFTWARE\\Eclipse Foundation\\JDK",
  "SOFTWARE\\Eclipse Adoptium\\JRE",
  "SOFTWARE\\Eclipse Adoptium\\JDK",
  "SOFTWARE\\Semeru\\JRE",
  "SOFTWARE\\Semeru\\JDK",
  "SOFTWARE\\Microsoft\\JDK",
  "SOFTWARE\\Azul Systems\\Zulu",
  "SOFTWARE\\BellSoft\\Liberica",
  "SOFTWARE\\Amazon\\Corretto",
];

export interface WindowsRegistryQuery {
  keyPath: string;
  view: "64" | "32";
}

export function buildWindowsJavaRegistryQueries(): WindowsRegistryQuery[] {
  const queries: WindowsRegistryQuery[] = [];
  for (const hive of ["HKEY_LOCAL_MACHINE", "HKEY_CURRENT_USER"]) {
    for (const sub of WINDOWS_JAVA_REGISTRY_SUBKEYS) {
      for (const view of ["64", "32"] as const) {
        queries.push({ keyPath: `${hive}\\${sub}`, view });
      }
    }
  }
  return queries;
}

/** Parses `reg query` output, returning every REG_SZ / REG_EXPAND_SZ value. */
export function parseRegistrySzValues(stdout: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const m = /^\s{2,}(.+?)\s{2,}REG_(?:EXPAND_)?SZ(?:\s{2,}(.*))?$/.exec(rawLine);
    if (!m) continue;
    const name = (m[1] ?? "").trim();
    const value = (m[2] ?? "").trim();
    if (!name || name === "(Default)") continue;
    out.push([name, value]);
  }
  return out;
}

export async function queryRegistrySzValues(keyPath: string, view: "64" | "32" = "64"): Promise<Array<[string, string]>> {
  return new Promise((resolve) => {
    execFile(
      "reg",
      ["query", keyPath, "/s", `/reg:${view}`],
      { timeout: 8000, windowsHide: true, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        if (err) resolve([]);
        else resolve(parseRegistrySzValues(stdout ?? ""));
      },
    );
  });
}

const REG_ENV_KEYS = [
  "HKEY_CURRENT_USER\\Environment",
  "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment",
];

/**
 * Reads persisted user/system environment variables (JAVA_HOME, Path, …) from
 * the Windows registry. Node's `process.env` is a snapshot taken at boot, so
 * registry reads pick up changes made after the backend started.
 */
export async function readWindowsRegistryEnvironment(): Promise<Record<string, string>> {
  const merged: Record<string, string> = {};
  for (const keyPath of REG_ENV_KEYS) {
    const entries = await queryRegistrySzValues(keyPath, "64");
    for (const [name, value] of entries) {
      if (!(name in merged)) merged[name] = value; // first (user) wins
    }
  }
  return merged;
}

export function lookupEnvCaseInsensitive(env: Record<string, string | undefined>, name: string): string | undefined {
  const direct = env[name];
  if (direct !== undefined) return direct;
  const lower = name.toLowerCase();
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === lower) return env[key];
  }
  return undefined;
}

/** Expands %VAR% references using the supplied environment (and process.env). */
export function expandWindowsEnv(value: string, env: Record<string, string | undefined> = process.env): string {
  return value.replace(/%([^%]+)%/g, (whole, rawName: string) => {
    const resolved = lookupEnvCaseInsensitive(env, rawName) ?? lookupEnvCaseInsensitive(process.env, rawName);
    return resolved !== undefined && resolved.length > 0 ? resolved : whole;
  });
}

export function cleanCandidatePath(raw: string, env: Record<string, string | undefined> = process.env): string | null {
  let value = raw.trim();
  if (value.startsWith("\"") && value.endsWith("\"") && value.length >= 2) value = value.slice(1, -1).trim();
  if (!value) return null;
  if (process.platform === "win32") value = expandWindowsEnv(value, env);
  return value;
}

/** Paths that exist but are shell shims / broken stubs rather than a real JDK. */
export function isExcludedJavaCandidatePath(candidatePath: string): boolean {
  const normalized = candidatePath.replace(/\//g, "\\").toLowerCase();
  // HMCL excludes Oracle's javapath shim directory: the shim only works while
  // the Oracle JRE it points at is installed and reports confusing versions.
  return normalized.includes("\\common files\\oracle\\java\\");
}

/** HMCL skips IKVM-converted java binaries; they are not real JDKs. */
export function hasIkvmMarker(binPath: string): boolean {
  try {
    return fs.existsSync(path.join(path.dirname(binPath), "ikvm.properties"));
  } catch {
    return false;
  }
}

export function realPathKey(p: string): string {
  let resolved = p;
  try {
    resolved = fs.realpathSync(p);
  } catch {
    resolved = path.resolve(p);
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export interface JavaRootGroup {
  roots: string[];
  /** How many directory levels below each root to walk (0 = root itself). */
  maxDepth: number;
  followSymlinks?: boolean;
}

export interface StandardJavaLocations {
  groups: JavaRootGroup[];
  /** Direct executable paths that do not follow the <home>/bin/java layout. */
  executables: string[];
}

function matchingSubdirs(root: string, pattern: RegExp): string[] {
  try {
    return fs
      .readdirSync(root)
      .filter((name) => pattern.test(name))
      .map((name) => path.join(root, name));
  } catch {
    return [];
  }
}

function uniquePaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of paths) {
    const clean = p.trim();
    if (!clean) continue;
    const key = process.platform === "win32" ? clean.toLowerCase() : clean;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * Well-known Java installation roots per OS. Modeled on HMCL / PrismLauncher:
 * vendor program directories, SDKMAN / asdf / IntelliJ .jdks / Gradle toolchains,
 * Mojang's official launcher runtime directories, Prism/MultiMC managed Javas,
 * Homebrew openjdk formulae, JetBrains Toolbox and Android Studio JBRs.
 */
export function buildStandardJavaLocations(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
  home: string = os.homedir(),
): StandardJavaLocations {
  const groups: JavaRootGroup[] = [];
  const executables: string[] = [];

  if (platform === "win32") {
    const pf = env["ProgramFiles"] ?? "C:\\Program Files";
    const pf86 = env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
    const localAppData = env["LOCALAPPDATA"] ?? path.join(home, "AppData", "Local");
    const appData = env["APPDATA"] ?? path.join(home, "AppData", "Roaming");
    const programData = env["ProgramData"] ?? "C:\\ProgramData";

    const vendorRoots = uniquePaths([
      `${pf}\\Java`,
      `${pf86}\\Java`,
      `${pf}\\Eclipse Adoptium`,
      `${pf86}\\Eclipse Adoptium`,
      `${pf}\\Eclipse Foundation`,
      `${pf86}\\Eclipse Foundation`,
      `${pf}\\AdoptOpenJDK`,
      `${pf86}\\AdoptOpenJDK`,
      `${pf}\\Zulu`,
      `${pf86}\\Zulu`,
      `${pf}\\Microsoft`,
      `${pf86}\\Microsoft`,
      `${pf}\\Amazon Corretto`,
      `${pf86}\\Amazon Corretto`,
      `${pf}\\BellSoft`,
      `${pf86}\\BellSoft`,
      `${pf}\\Semeru`,
      `${pf86}\\Semeru`,
      `${pf}\\Temurin`,
      `${pf86}\\Temurin`,
      `${pf}\\GraalVM`,
      `${pf}\\JetBrains`,
      `${pf}\\Android`,
      `${localAppData}\\Programs\\Eclipse Adoptium`,
      `${localAppData}\\Programs\\Java`,
      `${localAppData}\\Programs\\Zulu`,
      `${localAppData}\\Programs\\Microsoft`,
      `${localAppData}\\Programs\\BellSoft`,
      `${localAppData}\\Programs\\AdoptOpenJDK`,
      path.join(home, ".jdks"),
      path.join(home, ".sdkman", "candidates", "java"),
      path.join(home, ".asdf", "installs", "java"),
      path.join(home, ".gradle", "jdks"),
    ]);
    groups.push({ roots: vendorRoots, maxDepth: 1 });

    const nestedRoots = uniquePaths([
      `${pf}\\JetBrains`,
      `${pf}\\Android`,
      `${localAppData}\\JetBrains\\Toolbox\\apps`,
      `${localAppData}\\Packages\\Microsoft.4297127D64EC6_8wekyb3d8bbwe\\LocalCache\\Local\\runtime`,
      `${pf86}\\Minecraft Launcher\\runtime`,
      `${appData}\\.minecraft\\runtime`,
      `${appData}\\PrismLauncher\\java`,
      `${appData}\\MultiMC\\java`,
      `${appData}\\.hmcl\\java`,
      path.join(home, "scoop", "apps"),
      `${programData}\\chocolatey\\lib`,
    ]);
    groups.push({ roots: nestedRoots, maxDepth: 4, followSymlinks: true });
  } else if (platform === "darwin") {
    const vendorRoots = uniquePaths([
      "/Library/Java/JavaVirtualMachines",
      path.join(home, "Library", "Java", "JavaVirtualMachines"),
      "/System/Library/Java/JavaVirtualMachines",
      path.join(home, ".sdkman", "candidates", "java"),
      path.join(home, ".asdf", "installs", "java"),
      path.join(home, ".jdks"),
      path.join(home, ".gradle", "jdks"),
    ]);
    groups.push({ roots: vendorRoots, maxDepth: 1 });

    const homebrewOpts = [
      ...matchingSubdirs("/opt/homebrew/opt", /^(openjdk|java)(@.*)?$/i),
      ...matchingSubdirs("/usr/local/opt", /^(openjdk|java)(@.*)?$/i),
    ];
    groups.push({ roots: homebrewOpts, maxDepth: 4, followSymlinks: true });

    const runtimeRoots = uniquePaths([
      path.join(home, "Library", "Application Support", "minecraft", "runtime"),
      path.join(home, "Library", "Application Support", "PrismLauncher", "java"),
      path.join(home, "Library", "Application Support", "MultiMC", "java"),
    ]);
    groups.push({ roots: runtimeRoots, maxDepth: 4, followSymlinks: true });

    executables.push(
      "/Library/Internet Plug-Ins/JavaAppletPlugin.plugin/Contents/Home/bin/java",
      "/System/Library/Frameworks/JavaVM.framework/Versions/Current/Commands/java",
    );
  } else {
    const vendorRoots = uniquePaths([
      "/usr/lib/jvm",
      "/usr/lib32/jvm",
      "/usr/lib64/jvm",
      "/usr/java",
      "/usr/local/java",
      "/usr/local/jvm",
      "/opt/java",
      "/opt/jdk",
      "/opt/jvm",
      path.join(home, ".sdkman", "candidates", "java"),
      path.join(home, ".asdf", "installs", "java"),
      path.join(home, ".jdks"),
      path.join(home, ".gradle", "jdks"),
    ]);
    groups.push({ roots: vendorRoots, maxDepth: 1 });

    const runtimeRoots = uniquePaths([
      path.join(home, ".minecraft", "runtime"),
      path.join(home, ".local", "share", "PrismLauncher", "java"),
      path.join(home, ".local", "share", "MultiMC", "java"),
    ]);
    groups.push({ roots: runtimeRoots, maxDepth: 4, followSymlinks: true });
  }

  return { groups, executables };
}

/** Root directories for the optional full-disk ("deep") scan. */
export function buildDeepScanRoots(
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): string[] {
  if (platform === "win32") {
    const drives: string[] = [];
    for (const letter of "CDEFGHIJKLMNOPQRSTUVWXYZ") {
      const root = `${letter}:\\`;
      try {
        if (fs.statSync(root).isDirectory()) drives.push(root);
      } catch {
        /* drive does not exist */
      }
    }
    return drives.length > 0 ? drives : [home];
  }
  return uniquePaths(["/", home]);
}

const GENERIC_PRUNED_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  ".svn",
  ".hg",
  ".cache",
  ".npm",
  ".pnpm-store",
  ".cargo",
  ".rustup",
  "$recycle.bin",
  "system volume information",
  "perflogs",
  "recovery",
  "msocache",
  "package cache",
]);

const WINDOWS_PRUNED_DIR_NAMES = new Set(["windows", "winsxs"]);

const POSIX_TOPLEVEL_PRUNED = new Set([
  "proc",
  "sys",
  "dev",
  "run",
  "tmp",
  "var",
  "mnt",
  "media",
  "boot",
  "snap",
  "lost+found",
  "private",
  "system",
  "volumes",
  "network",
  "cores",
]);

/** Child directories inside a macOS .app bundle that may contain a bundled JRE. */
const APP_BUNDLE_JAVA_DIRS = new Set(["jbr", "jre", "runtime", "java", "home"]);

const WINDOWS_DEEP_PRUNED_PATH_FRAGMENTS = [
  "/appdata/local/temp",
  "/appdata/local/packages",
  "/appdata/local/microsoft/windowsapps",
  "/appdata/local/jetbrains/toolbox/apps",
  "/appdata/local/npm-cache",
  "/appdata/local/pnpm",
  "/appdata/local/yarn",
  "/appdata/local/electron",
  "/appdata/local/electron-builder",
];

/** Pruning predicate for the deep scan: skips system/cache/build trees. */
export function shouldPruneDeepScanDir(
  platform: NodeJS.Platform,
  dirPath: string,
  name: string,
): boolean {
  const lowerName = name.toLowerCase();
  if (GENERIC_PRUNED_DIR_NAMES.has(lowerName)) return true;
  if (platform === "win32") {
    if (WINDOWS_PRUNED_DIR_NAMES.has(lowerName)) return true;
    const normalized = dirPath.replace(/\\/g, "/").toLowerCase();
    for (const fragment of WINDOWS_DEEP_PRUNED_PATH_FRAGMENTS) {
      if (normalized.includes(fragment)) return true;
    }
    return false;
  }
  const parent = path.dirname(dirPath);
  if (parent === "/" && POSIX_TOPLEVEL_PRUNED.has(lowerName)) return true;
  if (platform === "darwin") {
    const parentLower = parent.toLowerCase();
    if (parentLower.endsWith(".app/contents")) {
      return !APP_BUNDLE_JAVA_DIRS.has(lowerName);
    }
  }
  return false;
}

export interface JavaWalkOptions {
  maxDepth: number;
  maxDirs?: number;
  timeBudgetMs?: number;
  followSymlinks?: boolean;
  prune?: (dirPath: string, name: string) => boolean;
}

export interface JavaWalkResult {
  executables: string[];
  dirsVisited: number;
  timedOut: boolean;
}

interface WalkQueueItem {
  dir: string;
  depth: number;
  key: string;
}

function javaExecutableFromEntries(
  dir: string,
  names: Set<string>,
  platform: NodeJS.Platform,
): string | null {
  const bin = platform === "win32" ? "java.exe" : "java";
  const check = (candidate: string): string | null => {
    try {
      return fs.statSync(candidate).isFile() ? candidate : null;
    } catch {
      return null;
    }
  };
  if (names.has("bin")) {
    const hit = check(path.join(dir, "bin", bin));
    if (hit) return hit;
  }
  if (names.has("jre")) {
    const hit = check(path.join(dir, "jre", "bin", bin));
    if (hit) return hit;
  }
  if (platform === "darwin" && names.has("Contents")) {
    const hit = check(path.join(dir, "Contents", "Home", "bin", bin));
    if (hit) return hit;
    const jreHit = check(path.join(dir, "Contents", "Home", "jre", "bin", bin));
    if (jreHit) return jreHit;
  }
  return null;
}

/**
 * Breadth-first walk over directory trees looking for Java homes. A directory
 * containing bin/java(.exe), jre/bin/java or (macOS) Contents/Home/bin/java is
 * reported and not descended into. Bounded by depth, directories visited and a
 * wall-clock budget so even a full-disk deep scan cannot hang forever.
 */
export async function walkForJavaExecutables(
  roots: string[],
  options: JavaWalkOptions,
): Promise<JavaWalkResult> {
  const platform = process.platform;
  const maxDirs = options.maxDirs ?? 20_000;
  const deadline = Date.now() + (options.timeBudgetMs ?? 10_000);
  const found = new Set<string>();
  const visited = new Set<string>();
  const queued = new Set<string>();
  const queue: WalkQueueItem[] = [];

  const enqueue = (dir: string, depth: number): void => {
    if (!dir.trim()) return;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(dir);
    } catch {
      return;
    }
    if (!stat.isDirectory()) return;
    const key = realPathKey(dir);
    if (visited.has(key) || queued.has(key)) return;
    queued.add(key);
    queue.push({ dir: path.resolve(dir), depth, key });
  };

  for (const root of roots) enqueue(root, 0);

  let index = 0;
  let dirsVisited = 0;
  let timedOut = false;
  while (index < queue.length) {
    if (dirsVisited >= maxDirs || Date.now() > deadline) {
      timedOut = true;
      break;
    }
    const item = queue[index]!;
    index += 1;
    if (visited.has(item.key)) continue;
    visited.add(item.key);
    queued.delete(item.key);

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(item.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    dirsVisited += 1;

    const names = new Set(
      entries.map((entry) => (platform === "win32" ? entry.name.toLowerCase() : entry.name)),
    );
    const hit = javaExecutableFromEntries(item.dir, names, platform);
    if (hit) {
      found.add(hit);
      continue; // a Java home: no need to search inside it
    }
    if (item.depth >= options.maxDepth) continue;

    for (const entry of entries) {
      const isDirEntry = entry.isDirectory();
      const isLink = entry.isSymbolicLink();
      if (!isDirEntry && !(isLink && options.followSymlinks)) continue;
      const child = path.join(item.dir, entry.name);
      if (options.prune?.(child, entry.name)) continue;
      if (isLink) {
        try {
          if (!fs.statSync(child).isDirectory()) continue;
        } catch {
          continue;
        }
      }
      let key: string;
      try {
        key = realPathKey(child);
      } catch {
        continue;
      }
      if (visited.has(key) || queued.has(key)) continue;
      queued.add(key);
      queue.push({ dir: child, depth: item.depth + 1, key });
    }

    if (dirsVisited % 200 === 0) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  return { executables: [...found], dirsVisited, timedOut };
}

/** Directories that can contain launchable Java binaries. */
export function deepScanRootsForPlatform(): string[] {
  return buildDeepScanRoots(process.platform, os.homedir());
}

export { JAVA_REGISTRY_VALUE_NAMES };
