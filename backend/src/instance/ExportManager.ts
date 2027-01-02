import fs from "node:fs";
import path from "node:path";
import { ValidationError } from "../errors/index.js";
import { AppConfig } from "../config/env.js";
import { Logger } from "../config/logger.js";
import { InstanceService } from "../services/instance-service.js";
import { assertInside } from "../utils/paths.js";
import { externalGameDir, isExcludedPath, listGameEntries, nestedLauncherDirs } from "../utils/game-dir.js";
import { MAX_EXPORT_BYTES, MAX_EXPORT_ENTRIES } from "../utils/zip-safety.js";

export interface ExportManifest {
  format: "md3-instance";
  version: 1;
  instanceId: string;
  name: string;
  minecraftVersion: string;
  loader: string;
  loaderVersion: string | null;
  exportedAt: string;
  /** Relative paths (posix) omitted from the archive for privacy or safety. */
  excluded?: string[];
}

export interface ExportResult {
  fileName: string;
  sizeBytes: number;
  path: string;
}

export interface ExportOptions {
  /**
   * Include personal world saves (`saves/`). Off by default: worlds may contain
   * private builds, chat logs, player data and coordinates.
   */
  includeSaves?: boolean;
  /** Override the entry-count cap (tests / advanced callers). */
  maxEntries?: number;
  /** Override the aggregate uncompressed-byte cap (tests / advanced callers). */
  maxBytes?: number;
  /** Export Modrinth .mrpack instead of the default MD3 .zip. */
  format?: "md3" | "mrpack";
}

/** Directory names skipped at any depth: logs, crash reports, screenshots and
 * credential / account stores are private or machine-specific. */
export const EXPORT_EXCLUDED_DIRS: ReadonlySet<string> = new Set([
  "logs",
  "crash-reports",
  "screenshots",
  ".secret",
  ".cache",
  "webcache",
  "webcache2",
  "temp",
]);

/** File names skipped at any depth: launcher/game settings and token files. */
export const EXPORT_EXCLUDED_FILES: ReadonlySet<string> = new Set([
  "options.txt",
  "optionsof.txt",
  "optionsshaders.txt",
  "usercache.json",
  "usernamecache.json",
  "launcher_accounts.json",
  "launcher_profiles.json",
  "launcher_profiles_microsoft_store.json",
  "launcher_msa_credentials.bin",
  ".secret",
  "credentials.json",
  "pack.json",
]);

/** Personal directory skipped unless `includeSaves` is set. */
const SAVES_DIR = "saves";

/** Extension patterns skipped at any depth (game/launcher log files). */
const EXCLUDED_EXTENSIONS = [".log", ".log.gz", ".log.lck"];

/** Cap on how many excluded paths are recorded in the manifest. */
const MAX_RECORDED_EXCLUDED = 200;

interface ArchiveFile {
  realPath: string;
  rel: string;
  size: number;
}

interface CollectResult {
  files: ArchiveFile[];
  excluded: string[];
  totalBytes: number;
}

/**
 * Returns true when a relative posix path must stay out of the export.
 * Matching is case-insensitive on Windows-style archives to avoid leaking
 * files through casing differences.
 */
export function isExcludedFromExport(relPosix: string, includeSaves = false): boolean {
  const segments = relPosix.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) return false;
  const lower = segments.map((s) => s.toLowerCase());
  for (let i = 0; i < lower.length; i += 1) {
    const seg = lower[i]!;
    if (EXPORT_EXCLUDED_DIRS.has(seg)) return true;
    if (!includeSaves && seg === SAVES_DIR) return true;
    // Only a trailing segment is a file name; intermediate segments are dirs.
    if (i === lower.length - 1) {
      if (EXPORT_EXCLUDED_FILES.has(seg)) return true;
      if (EXCLUDED_EXTENSIONS.some((ext) => seg.endsWith(ext))) return true;
    }
  }
  return false;
}

/**
 * Exports an instance to a self-contained `.zip` package. The archive carries
 * a `pack.json` manifest (reconstructing DB-backed settings) plus the shareable
 * instance directory contents, so it round-trips through ImportManager on any
 * machine. Private data (logs, crash reports, screenshots, settings, credentials
 * and—unless explicitly requested—world saves) is excluded. Compression is
 * streamed asynchronously into a temporary file and renamed into place on
 * success, with entry-count and size limits enforced up front.
 */
export class ExportManager {
  constructor(
    private readonly config: AppConfig,
    private readonly instances: InstanceService,
    private readonly logger: Logger,
  ) {}

  async exportInstance(instanceId: string, opts: ExportOptions = {}): Promise<ExportResult> {
    const inst = await this.instances.get(instanceId);
    await this.instances.assertIdle(instanceId);

    const custom = externalGameDir(this.config, instanceId, inst);
    const src = custom ?? path.join(this.config.instancesDir, instanceId);
    if (!custom) assertInside(this.config.instancesDir, src);
    if (!fs.existsSync(src)) {
      throw new Error(`Instance directory missing: ${src}`);
    }

    const includeSaves = opts.includeSaves ?? false;
    const maxEntries = opts.maxEntries ?? MAX_EXPORT_ENTRIES;
    const maxBytes = opts.maxBytes ?? MAX_EXPORT_BYTES;

    const isMrpack = opts.format === "mrpack";
    const fileName = `${sanitizeFileName(inst.name)}-${stamp()}.${isMrpack ? "mrpack" : "zip"}`;
    const destDir = path.join(this.config.exportsDir, instanceId);
    assertInside(this.config.exportsDir, destDir);
    fs.mkdirSync(destDir, { recursive: true });
    const dest = path.join(destDir, fileName);
    assertInside(this.config.exportsDir, dest);

    this.logger.info({ instanceId, fileName, includeSaves }, "export starting");

    const collected = await collectFiles(src, includeSaves, maxEntries, maxBytes, {
      topLevel: custom ? new Set(listGameEntries(this.config, custom, "export")) : null,
      excluded: nestedLauncherDirs(this.config, src),
    });

    if (isMrpack) return this.writeMrpack(instanceId, inst, collected, dest, fileName, opts);

    const manifest: ExportManifest = {
      format: "md3-instance",
      version: 1,
      instanceId,
      name: inst.name,
      minecraftVersion: inst.minecraftVersion,
      loader: inst.loader,
      loaderVersion: inst.loaderVersion,
      exportedAt: new Date().toISOString(),
      ...(collected.excluded.length > 0 ? { excluded: collected.excluded } : {}),
    };

    const tmp = `${dest}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
    try {
      const yazl = await import("yazl");
      const zip = new yazl.ZipFile();
      zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), "utf8"), "pack.json");
      for (const file of collected.files) {
        zip.addFile(file.realPath, file.rel);
      }
      await writeZipToFile(zip, tmp);
      await fs.promises.rename(tmp, dest);
    } catch (err) {
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
      this.logger.error({ err, instanceId, fileName }, "export failed");
      throw err;
    }

    const stat = await fs.promises.stat(dest);
    this.logger.info(
      {
        instanceId,
        fileName,
        sizeBytes: stat.size,
        entries: collected.files.length + 1,
        uncompressedBytes: collected.totalBytes,
        excluded: collected.excluded.length,
      },
      "export completed",
    );
    return { fileName, sizeBytes: stat.size, path: dest };
  }

  /** Writes a Modrinth .mrpack: index + overrides/<instance files>. */
  private async writeMrpack(
    instanceId: string,
    inst: { name: string; minecraftVersion: string; loader: string; loaderVersion: string | null },
    collected: CollectResult,
    dest: string,
    fileName: string,
    opts: ExportOptions,
  ): Promise<ExportResult> {
    const loaderKey: Record<string, string> = {
      fabric: "fabric-loader",
      quilt: "quilt-loader",
      forge: "forge",
      neoforge: "neoforge",
    };
    const dependencies: Record<string, string> = {
      minecraft: inst.minecraftVersion,
    };
    if (inst.loader !== "vanilla" && loaderKey[inst.loader] && inst.loaderVersion) {
      dependencies[loaderKey[inst.loader]!] = inst.loaderVersion;
    }
    const index = {
      formatVersion: 1,
      game: "minecraft",
      versionId: "1.0.0",
      name: inst.name,
      summary: `Exported by ${this.config.env.LAUNCHER_NAME || "Launcher"}`,
      files: [] as Array<Record<string, unknown>>,
      dependencies,
    };
    const tmp = `${dest}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
    try {
      const yazl = await import("yazl");
      const zip = new yazl.ZipFile();
      zip.addBuffer(Buffer.from(JSON.stringify(index, null, 2), "utf8"), "modrinth.index.json");
      for (const file of collected.files) {
        const rel = file.rel.startsWith(".minecraft/") ? file.rel.slice(".minecraft/".length) : file.rel;
        zip.addFile(file.realPath, `overrides/${rel}`);
      }
      await writeZipToFile(zip, tmp);
      await fs.promises.rename(tmp, dest);
    } catch (err) {
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
      this.logger.error({ err, instanceId, fileName }, "mrpack export failed");
      throw err;
    }
    const stat = await fs.promises.stat(dest);
    this.logger.info({ instanceId, fileName, sizeBytes: stat.size, format: "mrpack" }, "mrpack export completed");
    return { fileName, sizeBytes: stat.size, path: dest };
  }
}

/**
 * Walks the instance directory without following symlinks (symlinks are
 * skipped to prevent escaping the instance root or looping forever), applies
 * the privacy filter, and enforces the entry-count / byte limits.
 */
async function collectFiles(
  root: string,
  includeSaves: boolean,
  maxEntries: number,
  maxBytes: number,
  scope: { topLevel: Set<string> | null; excluded: string[] },
): Promise<CollectResult> {
  const files: ArchiveFile[] = [];
  const excludedSet = new Set<string>();
  let totalBytes = 0;
  let entryCount = 0; // plus one for pack.json

  const recordExcluded = (rel: string): void => {
    if (excludedSet.size < MAX_RECORDED_EXCLUDED) excludedSet.add(rel);
  };

  const walk = async (dir: string, relDir: string): Promise<void> => {
    let names: string[];
    try {
      names = await fs.promises.readdir(dir);
    } catch {
      return;
    }
    names.sort();
    for (const name of names) {
      const realPath = path.join(dir, name);
      const rel = relDir ? `${relDir}/${name}` : name;
      if (scope.topLevel && dir === root && !scope.topLevel.has(name)) continue;
      if (isExcludedPath(scope.excluded, realPath)) continue;
      let stat: fs.Stats;
      try {
        stat = await fs.promises.lstat(realPath);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) {
        recordExcluded(rel);
        continue;
      }
      if (stat.isDirectory()) {
        if (isExcludedFromExport(rel, includeSaves)) {
          recordExcluded(rel);
          continue;
        }
        await walk(realPath, rel);
        continue;
      }
      if (!stat.isFile()) continue;
      if (isExcludedFromExport(rel, includeSaves)) {
        recordExcluded(rel);
        continue;
      }
      entryCount += 1;
      if (entryCount + 1 > maxEntries) {
        throw new ValidationError(`导出内容条目过多（超过 ${maxEntries} 个），已中止导出`);
      }
      if (stat.size > maxBytes || totalBytes + stat.size > maxBytes) {
        throw new ValidationError(`导出内容过大（超过上限 ${maxBytes} 字节），已中止导出`);
      }
      totalBytes += stat.size;
      files.push({ realPath, rel, size: stat.size });
    }
  };

  await walk(root, scope.topLevel ? ".minecraft" : "");
  return { files, excluded: [...excludedSet].sort(), totalBytes };
}

/** Streams the yazl archive to a file and resolves once the file is closed. */
async function writeZipToFile(
  zip: { outputStream: NodeJS.ReadableStream; end: () => void; on: (event: string, cb: (err: unknown) => void) => unknown },
  filePath: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown): void => {
      if (settled) return;
      settled = true;
      output.destroy();
      reject(err);
    };
    const output = fs.createWriteStream(filePath);
    output.on("error", fail);
    output.on("close", () => {
      if (settled) return;
      settled = true;
      resolve();
    });
    zip.on("error", fail);
    zip.outputStream.pipe(output);
    try {
      zip.end();
    } catch (err) {
      fail(err);
    }
  });
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^\w\u4e00-\u9fa5.-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "instance";
}

function stamp(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
