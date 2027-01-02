import fs from "node:fs";
import path from "node:path";
import type AdmZip from "adm-zip";
import { AppConfig } from "../config/env.js";
import { Logger } from "../config/logger.js";
import { InstanceService } from "../services/instance-service.js";
import { ValidationError } from "../errors/index.js";
import { resolveInside } from "../utils/paths.js";
import { effectiveGameDir, type GameDirRow } from "../utils/game-dir.js";
import { ExtractBudget, MAX_EXPORT_BYTES, MAX_EXPORT_ENTRIES } from "../utils/zip-safety.js";

export interface WorldExportResult {
  fileName: string;
  path: string;
  sizeBytes: number;
}

export interface WorldArchiveFile {
  realPath: string;
  rel: string;
  size: number;
}

function assertWorldName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200 || trimmed === "." || trimmed === ".." ||
    trimmed.startsWith(".") || trimmed.includes("/") || trimmed.includes("\\")) {
    throw new ValidationError("Invalid world name");
  }
  return trimmed;
}

function sanitizeWorldFileName(name: string): string {
  const cleaned = name.replace(/[^\w\u4e00-\u9fa5.-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "world";
}

function stamp(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Collects regular files beneath a world directory (symlinks skipped). */
export async function collectWorldFiles(root: string, maxEntries = MAX_EXPORT_ENTRIES, maxBytes = MAX_EXPORT_BYTES): Promise<WorldArchiveFile[]> {
  const files: WorldArchiveFile[] = [];
  let totalBytes = 0;
  const walk = async (dir: string, rel: string): Promise<void> => {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const realPath = path.join(dir, entry.name);
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { await walk(realPath, childRel); continue; }
      if (!entry.isFile()) continue;
      const stat = await fs.promises.lstat(realPath);
      if (stat.size > maxBytes || totalBytes + stat.size > maxBytes) {
        throw new ValidationError(`世界存档过大（超过上限 ${maxBytes} 字节），已中止导出`);
      }
      totalBytes += stat.size;
      if (files.length + 1 > maxEntries) {
        throw new ValidationError(`世界存档条目过多（超过 ${maxEntries} 个），已中止导出`);
      }
      files.push({ realPath, rel: childRel, size: stat.size });
    }
  };
  await walk(root, "");
  return files;
}

/** World archive export / import manager (saves/<world> <-> zip). */
export class WorldManager {
  constructor(
    private readonly config: AppConfig,
    private readonly instances: InstanceService,
    private readonly logger: Logger,
  ) {}

  private savesDir(instanceId: string, row: GameDirRow): string {
    return path.join(effectiveGameDir(this.instances, instanceId, row), "saves");
  }

  private async worldDir(instanceId: string, worldName: string): Promise<string> {
    const world = assertWorldName(worldName);
    const row = await this.instances.require(instanceId);
    const dir = resolveInside(this.savesDir(instanceId, row), world);
    if (!fs.existsSync(path.join(dir, "level.dat"))) {
      throw new ValidationError(`世界存档「${world}」不存在`);
    }
    return dir;
  }

  /** Packs a single world save into a zip archive under exports/<instanceId>/. */
  async exportWorld(instanceId: string, worldName: string): Promise<WorldExportResult> {
    const world = assertWorldName(worldName);
    const dir = await this.worldDir(instanceId, world);
    await this.instances.assertIdle(instanceId);
    const files = await collectWorldFiles(dir);
    if (!files.some((f) => f.rel === "level.dat")) {
      throw new ValidationError(`世界存档「${world}」缺少 level.dat`);
    }
    const fileName = `${sanitizeWorldFileName(world)}-${stamp()}.zip`;
    const destDir = path.join(this.config.exportsDir, instanceId);
    fs.mkdirSync(destDir, { recursive: true });
    const dest = resolveInside(destDir, fileName);
    const tmp = `${dest}.${process.pid}-${Date.now()}.tmp`;
    const yazl = await import("yazl");
    const zip = new yazl.ZipFile();
    for (const f of files) zip.addFile(f.realPath, f.rel, { compress: true });
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const out = fs.createWriteStream(tmp);
        const fail = (err: unknown): void => {
          if (settled) return;
          settled = true;
          out.destroy();
          reject(err);
        };
        out.on("error", fail);
        out.on("close", () => { if (!settled) { settled = true; resolve(); } });
        zip.on("error", fail);
        zip.outputStream.pipe(out);
        zip.end();
      });
      await fs.promises.rename(tmp, dest);
    } catch (err) {
      await fs.promises.rm(tmp, { force: true });
      throw err;
    }
    const stat = await fs.promises.stat(dest);
    this.logger.info({ instanceId, world, fileName, sizeBytes: stat.size }, "world exported");
    return { fileName, path: dest, sizeBytes: stat.size };
  }

  /**
   * Unpacks a world zip into saves/<name>. Accepts archives where level.dat is
   * at the root or inside a single top-level directory. Extracts to a temp
   * directory first so a failed import never leaves a partial world behind.
   */
  async importWorldFrom(instanceId: string, archivePath: string, originalName?: string): Promise<string> {
    const row = await this.instances.require(instanceId);
    await this.instances.assertIdle(instanceId);
    const AdmZipCtor = (await import("adm-zip")).default;
    let zip: AdmZip;
    try { zip = new AdmZipCtor(archivePath); }
    catch { throw new ValidationError("无法读取世界压缩包"); }
    const entries = zip.getEntries();
    const topDirs = new Set(entries.map((e) => e.entryName.split("/")[0]).filter(Boolean));
    let prefix = "";
    if (!entries.some((e) => /^level\.dat$/i.test(e.entryName)) && topDirs.size === 1) {
      const only = [...topDirs][0]!;
      prefix = `${only}/`;
    }
    if (!entries.some((e) => {
      const n = e.entryName.replace(/\\/g, "/");
      return n === "level.dat" || (prefix && n === `${prefix}level.dat`);
    })) {
      throw new ValidationError("压缩包中未找到 level.dat，不是有效的世界存档");
    }
    const baseName = assertWorldName(
      (originalName ?? path.basename(archivePath)).replace(/\.[^.]+$/, "") || "world",
    );
    const savesDir = this.savesDir(instanceId, row);
    fs.mkdirSync(savesDir, { recursive: true });
    let finalName = baseName;
    for (let i = 1; fs.existsSync(path.join(savesDir, finalName)); i += 1) finalName = `${baseName}-${i}`;
    const dest = resolveInside(savesDir, finalName);
    const tmpDir = resolveInside(savesDir, `.import-${process.pid}-${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const budget = new ExtractBudget();
    try {
      for (const entry of entries) {
        const name = entry.entryName.replace(/\\/g, "/");
        if (prefix && !name.startsWith(prefix)) continue;
        const rel = prefix ? name.slice(prefix.length) : name;
        if (!rel) continue;
        budget.reserve(entry);
        const safe = resolveInside(tmpDir, rel);
        if (entry.isDirectory) {
          fs.mkdirSync(safe, { recursive: true });
          continue;
        }
        const data = entry.getData();
        budget.commit(entry, data.length);
        fs.mkdirSync(path.dirname(safe), { recursive: true });
        fs.writeFileSync(safe, data);
      }
      if (!fs.existsSync(path.join(tmpDir, "level.dat"))) {
        throw new ValidationError("压缩包中未找到 level.dat，不是有效的世界存档");
      }
      await fs.promises.rename(tmpDir, dest);
    } catch (err) {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
      throw err;
    }
    this.logger.info({ instanceId, world: finalName }, "world imported");
    return finalName;
  }
}
