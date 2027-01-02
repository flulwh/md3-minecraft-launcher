import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AppConfig } from "../config/env.js";

export interface GameDirRow {
  id?: string;
  customGameDir?: string | null;
}

/** The configured custom game directory, or null when the default applies. */
export function customGameDirOf(row: GameDirRow | null | undefined): string | null {
  const custom = row?.customGameDir?.trim();
  return custom ? path.resolve(custom) : null;
}

/** Effective game directory; falls back to the default for rows without a custom one. */
export function effectiveGameDir(
  instances: { gameDirectory(instanceId: string): string },
  instanceId: string,
  row: GameDirRow | null | undefined,
): string {
  return customGameDirOf(row) ?? instances.gameDirectory(instanceId);
}

function normalize(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function samePath(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}

/** True when `child` lies strictly below `parent`. */
export function isStrictlyInside(parent: string, child: string): boolean {
  const rel = path.relative(normalize(parent), normalize(child));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** Custom directory for bulk operations; null when it is unset or equals the default one. */
export function externalGameDir(config: AppConfig, instanceId: string, row: GameDirRow | null | undefined): string | null {
  const custom = customGameDirOf(row);
  if (!custom) return null;
  return samePath(custom, path.join(config.instancesDir, instanceId, ".minecraft")) ? null : custom;
}

export const RESTORE_WORK_PREFIX = ".md3-restore-";
export const MIGRATE_WORK_PREFIX = ".md3-migrate-";

/**
 * Top-level entries that belong to Minecraft. Used as the fallback scope when
 * a custom game directory is not clearly dedicated to Minecraft.
 */
const GAME_ENTRIES = new Set([
  "saves", "mods", "coremods", "config", "configs", "defaultconfigs", "serverconfig",
  "resourcepacks", "texturepacks", "shaderpacks", "datapacks", "screenshots", "schematics",
  "replay_recordings", "kubejs", "scripts", "patchouli_books", "global_packs", "openloader",
  "moonlight-global-datapacks", "journeymap", "xaero", "xaerowaypoints", "xaeroworldmap",
  "local", "stats", "resources", "modpack", "packmenu", "fancymenu", "emotes", "essential",
  "options.txt", "optionsof.txt", "optionsshaders.txt", "servers.dat", "servers.dat_old",
  "hotbar.nbt", "realms_persistence.json",
]);

export function isGameEntry(name: string): boolean {
  return GAME_ENTRIES.has(name.toLowerCase());
}

/** Resolves links in the deepest existing ancestor so aliases of broad folders are caught. */
function realish(p: string): string {
  const resolved = path.resolve(p);
  try { return fs.realpathSync.native(resolved); } catch {
    const parent = path.dirname(resolved);
    return parent === resolved ? resolved : path.join(realish(parent), path.basename(resolved));
  }
}

const BROAD_NAMES = new Set([
  "desktop", "documents", "my documents", "downloads", "pictures", "music", "videos", "movies",
  "onedrive", "appdata", "roaming", "locallow", "program files", "program files (x86)",
  "programdata", "windows", "users", "public", "home", "桌面", "文档", "下载",
]);

/** Drive roots, the home folder and its ancestors, and well-known user/system folders. */
export function isBroadDir(dir: string): boolean {
  const home = os.homedir();
  const env = process.env;
  const known = [home, os.tmpdir(), env.APPDATA, env.LOCALAPPDATA, env.OneDrive, env.PUBLIC,
    env.ProgramFiles, env["ProgramFiles(x86)"], env.ProgramData, env.SystemRoot]
    .filter((d): d is string => Boolean(d));
  for (const candidate of new Set([path.resolve(dir), realish(dir)])) {
    const parent = path.dirname(candidate);
    if (parent === candidate) return true;
    const name = path.basename(candidate).toLowerCase();
    if (BROAD_NAMES.has(name) || name.startsWith("onedrive")) return true;
    for (const k of known) {
      for (const kk of [path.resolve(k), realish(k)]) {
        if (samePath(kk, candidate) || isStrictlyInside(candidate, kk)) return true;
      }
    }
    if (env.SystemRoot && isStrictlyInside(env.SystemRoot, candidate)) return true;
  }
  return false;
}

function kindOf(p: string): "file" | "dir" | null {
  const stat = fs.lstatSync(p, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink()) return null;
  return stat.isDirectory() ? "dir" : stat.isFile() ? "file" : null;
}

/** A folder used only for Minecraft: options.txt plus saves/ or mods/, in a non-broad location. */
export function isDedicatedGameDir(config: AppConfig, dir: string): boolean {
  if (kindOf(path.join(dir, "options.txt")) !== "file") return false;
  if (kindOf(path.join(dir, "saves")) !== "dir" && kindOf(path.join(dir, "mods")) !== "dir") return false;
  if (isBroadDir(dir)) return false;
  return nestedLauncherDirs(config, dir).length === 0 &&
    !(config.dataDir && samePath(config.dataDir, dir)) &&
    !(config.instancesDir && samePath(config.instancesDir, dir));
}

/** Regenerable, machine-specific or launcher-owned entries skipped in a dedicated dir. */
const SKIPPED_ENTRIES = new Set([
  "bin", "natives", "versions", "libraries", "assets", "runtime", "runtimes", "staging",
  "logs", "crash-reports", "debug", "cache", ".cache", "caches", ".fabric", "webcache", "webcache2",
  "server-resource-packs", "downloads", "temp", "tmp", ".mixin.out", "backups", "simplebackups",
  "pcl", ".hmcl", "hmcl.json", ".hmcl.json", "usercache.json", "usernamecache.json",
  "treatment_tags.json", "clientid.txt", "realms_persistence.json", "command_history.txt",
  "essential", "desktop.ini", "thumbs.db", ".ds_store", "toolkit-state.json", ".api-token",
  "$recycle.bin", "system volume information",
]);

const SKIPPED_PATTERNS = [
  /^launcher_/, /^hmcl.*\.(jar|exe|json)$/, /^plain craft launcher/, /^\.md3-/, /^\.restore-/,
  /^hs_err_pid/, /^replay_pid/, /\.(log|log\.gz|lck|lock|tmp|part|exe|dll|msi)$/,
];

const EXPORT_ONLY_SKIPPED = new Set(["servers.dat", "servers.dat_old", "xaero", "xaerowaypoints", "xaeroworldmap", "journeymap", "replay_recordings"]);

export function isSkippedGameEntry(name: string): boolean {
  const lower = name.toLowerCase();
  return SKIPPED_ENTRIES.has(lower) || SKIPPED_PATTERNS.some((re) => re.test(lower));
}

export type GameDirScope = "full" | "allowlist";

export function gameDirScope(config: AppConfig, dir: string): GameDirScope {
  return isDedicatedGameDir(config, dir) ? "full" : "allowlist";
}

export function inGameDirScope(scope: GameDirScope, name: string): boolean {
  return scope === "full" ? !isSkippedGameEntry(name) : isGameEntry(name);
}

export function listGameEntries(
  config: AppConfig,
  dir: string,
  purpose: "backup" | "duplicate" | "export" = "backup",
  scope: GameDirScope = gameDirScope(config, dir),
): string[] {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !entry.isSymbolicLink() && (entry.isFile() || entry.isDirectory()) &&
      inGameDirScope(scope, entry.name) &&
      !(purpose === "export" && scope === "full" && EXPORT_ONLY_SKIPPED.has(entry.name.toLowerCase())))
    .map((entry) => entry.name)
    .sort();
}

/** Launcher-owned stores nested below `root`; never copied into an archive of `root`. */
export function nestedLauncherDirs(config: AppConfig, root: string): string[] {
  return [config.backupsDir, config.exportsDir, config.dataDir, config.instancesDir,
    config.downloadsDir, config.cacheDir, config.minecraftDir, config.versionsDir,
    config.librariesDir, config.assetsDir, config.runtimesDir, config.logsDir]
    .filter((dir): dir is string => typeof dir === "string" && dir !== "" && isStrictlyInside(root, dir))
    .map((dir) => path.resolve(dir));
}

export function isExcludedPath(excluded: string[], target: string): boolean {
  const base = path.basename(target);
  if (base.startsWith(RESTORE_WORK_PREFIX) || base.startsWith(MIGRATE_WORK_PREFIX)) return true;
  return excluded.some((dir) => samePath(dir, target) || isStrictlyInside(dir, target));
}
