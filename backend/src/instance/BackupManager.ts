import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { AppConfig } from "../config/env.js";
import { Logger } from "../config/logger.js";
import { Database } from "../infrastructure/database/database.js";
import { EventBus, Events } from "../websocket/events.js";
import { AppError, NotFoundError, ValidationError } from "../errors/index.js";
import { InstanceService } from "../services/instance-service.js";
import { assertInside } from "../utils/paths.js";
import { externalGameDir, gameDirScope, inGameDirScope, isBroadDir, isExcludedPath, isStrictlyInside, samePath, listGameEntries, nestedLauncherDirs, RESTORE_WORK_PREFIX, type GameDirRow } from "../utils/game-dir.js";
import { loadToolkitState } from "../core/toolkit/toolkit-state.js";
import { listTree, openArchive, writeArchive, type OpenArchive } from "./backup-archive.js";

const CUSTOM_MARKER = ".md3-backup.json";
const GAME_PREFIX = ".minecraft";

/** Records what was backed up; markers without a scope predate full-scope backups. */
interface CustomMarker {
  layout: "custom";
  gameDir?: string;
  scope?: "full" | "allowlist";
  entries?: string[];
}

function parseMarker(text: string): CustomMarker {
  let parsed: Partial<CustomMarker> | null = null;
  try { parsed = JSON.parse(text) as Partial<CustomMarker>; } catch { /* handled below */ }
  if (!parsed || typeof parsed !== "object" ||
      (parsed.scope !== undefined && parsed.scope !== "full" && parsed.scope !== "allowlist") ||
      (parsed.entries !== undefined && !Array.isArray(parsed.entries)) ||
      (parsed.gameDir !== undefined && typeof parsed.gameDir !== "string")) {
    throw new ValidationError("备份标记文件无效");
  }
  return { ...parsed, layout: "custom" };
}
/** Shared across BackupManager instances (the launch path builds its own). */
const busy = new Set<string>();

export type BackupKind = "manual" | "prelaunch" | "postlaunch" | "auto" | "beforeDelete";

export interface BackupCreateOptions {
  kind?: BackupKind;
  label?: string;
}

export interface BackupDto {
  id: string;
  instanceId: string;
  kind: string;
  label: string | null;
  fileName: string;
  sizeBytes: number;
  fileCount: number;
  createdAt: string;
}

type BackupRow = Awaited<ReturnType<Database["client"]["instanceBackup"]["findUniqueOrThrow"]>>;

/**
 * Instance backup / restore.
 *
 * Each backup is a self-contained zip of the instance root directory
 * (`<instancesDir>/<instanceId>`), stored under `<dataDir>/backups/<instanceId>/`.
 * Backups are deliberately decoupled from the Instance row (no FK cascade) so a
 * "backup then delete" archive survives instance removal.
 */
export class BackupManager {
  constructor(
    private readonly config: AppConfig,
    private readonly db: Database,
    private readonly bus: EventBus,
    private readonly instances: InstanceService,
    private readonly logger: Logger,
  ) {}

  async create(instanceId: string, opts: BackupCreateOptions = {}): Promise<BackupDto> {
    const instance = await this.instances.require(instanceId);
    await this.instances.assertIdle(instanceId);
    return this.exclusive(instanceId, () => this.createLocked(instanceId, instance, opts));
  }

  private async createLocked(instanceId: string, instance: GameDirRow | undefined, opts: BackupCreateOptions): Promise<BackupDto> {
    const custom = externalGameDir(this.config, instanceId, instance);
    const src = custom ?? path.join(this.config.instancesDir, instanceId);
    if (!custom) assertInside(this.config.instancesDir, src);
    if (!fs.existsSync(src)) {
      throw new NotFoundError("Instance directory", instanceId);
    }

    const dir = this.backupsRoot(instanceId);
    fs.mkdirSync(dir, { recursive: true });
    const ts = stamp();
    const label = opts.label ? sanitizeLabel(opts.label) : "";
    const fileName = `${ts}-${crypto.randomUUID().slice(0, 8)}${label ? `-${label}` : ""}.zip`;
    const dest = path.join(dir, fileName);
    assertInside(this.config.backupsDir, dest);

    const excluded = nestedLauncherDirs(this.config, src);
    // Default backups keep contents at the zip root; custom ones are stored
    // under `.minecraft/` next to a marker identifying the layout.
    const scope = custom ? gameDirScope(this.config, custom) : "allowlist";
    const topLevel = custom ? listGameEntries(this.config, custom, "backup", scope) : [];
    const listing = custom
      ? await listTree(src, { topLevel, prefix: GAME_PREFIX, excluded })
      : await listTree(src, { excluded });
    const fileCount = listing.files.length;
    this.logger.info({ instanceId, fileName, fileCount, bytes: listing.bytes }, "backup starting");

    const tmp = `${dest}.tmp`;
    try {
      await writeArchive(tmp, listing, custom ? { name: CUSTOM_MARKER, body: JSON.stringify({ layout: "custom", gameDir: custom, scope, entries: topLevel } satisfies CustomMarker) } : undefined);
      await fs.promises.rename(tmp, dest);
    } catch (err) {
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
    const stat = fs.statSync(dest);

    this.logger.info({ instanceId, fileName, sizeBytes: stat.size }, "backup completed");
    const row = await this.db.client.instanceBackup.create({
      data: {
        instanceId,
        kind: opts.kind ?? "manual",
        ...(opts.label !== undefined ? { label: opts.label } : {}),
        fileName,
        sizeBytes: stat.size,
        fileCount,
      },
    });
    if (isAutomaticBackup(row)) {
      try {
        await this.applyRetention(instanceId);
      } catch (err) {
        this.logger.warn({ err, instanceId }, "automatic backup retention failed");
      }
    }
    this.bus.publish(Events.INSTANCE_UPDATED, { id: instanceId, action: "backup.done" }, instanceId);
    return this.toDto(row);
  }

  /**
   * Drops the oldest automatic backups beyond the user's retention. Read from
   * disk because the launch path owns a separate BackupManager instance.
   */
  private async applyRetention(instanceId: string): Promise<void> {
    const state = loadToolkitState(this.config.dataDir);
    if (state.backupRetentionEnabled !== true || !(state.backupRetention >= 1)) return;
    const automatic = (await this.list(instanceId)).filter(isAutomaticBackup);
    for (const old of automatic.slice(state.backupRetention)) await this.remove(instanceId, old.id);
  }

  private async exclusive<T>(instanceId: string, action: () => Promise<T>): Promise<T> {
    const key = path.resolve(this.config.backupsDir, instanceId);
    if (busy.has(key)) throw new AppError("CONFLICT", "该实例正在进行备份或恢复，请稍后再试", 409);
    busy.add(key);
    try { return await action(); } finally { busy.delete(key); }
  }

  async list(instanceId: string): Promise<BackupDto[]> {
    await this.instances.require(instanceId);
    const rows = await this.db.client.instanceBackup.findMany({
      where: { instanceId },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((r) => this.toDto(r));
  }

  async restore(instanceId: string, backupId: string): Promise<{ restored: boolean; fileCount: number }> {
    const instance = await this.instances.require(instanceId);
    await this.instances.assertIdle(instanceId);
    return this.exclusive(instanceId, () => this.restoreLocked(instanceId, backupId, instance));
  }

  private async restoreLocked(instanceId: string, backupId: string, instance: GameDirRow | undefined): Promise<{ restored: boolean; fileCount: number }> {
    const row = await this.requireBackup(backupId);
    if (row.instanceId !== instanceId) throw new NotFoundError("Backup", backupId);

    const src = this.backupPath(row);
    if (!fs.existsSync(src)) {
      throw new AppError("NOT_FOUND", "Backup archive is missing on disk", 404);
    }

    const custom = externalGameDir(this.config, instanceId, instance);
    const target = custom ?? path.join(this.config.instancesDir, instanceId);
    if (!custom) assertInside(this.config.instancesDir, target);

    this.logger.info({ instanceId, backupId, fileName: row.fileName }, "restore starting");

    const archive = await openArchive(src);
    let fileEntries = 0;
    try {
      const marker = archive.entries.find((entry) => entry.fileName === CUSTOM_MARKER);
      const isCustomArchive = marker !== undefined;
      if (isCustomArchive !== Boolean(custom)) {
        throw new ValidationError(isCustomArchive
          ? "该备份来自自定义游戏目录，请先恢复原来的自定义游戏目录设置"
          : "该备份创建于默认游戏目录，请先清除自定义游戏目录设置再恢复");
      }
      fileEntries = custom
        ? await this.restoreCustom(instanceId, archive, custom, parseMarker(await archive.readText(marker!)))
        : await this.restoreDefault(instanceId, backupId, archive, target);
    } finally {
      await archive.close();
    }

    this.logger.info({ instanceId, backupId, fileEntries }, "restore completed");
    this.bus.publish(Events.INSTANCE_UPDATED, { id: instanceId, action: "restored" }, instanceId);
    return { restored: true, fileCount: fileEntries };
  }

  /**
   * Replaces only the Minecraft entries contained in the archive. The custom
   * directory itself and anything unrelated in it are never moved or deleted.
   */
  private async restoreCustom(instanceId: string, archive: OpenArchive, target: string, marker: CustomMarker): Promise<number> {
    const scope = marker.scope ?? "allowlist";
    const recorded = marker.entries ? new Set(marker.entries) : null;
    if (scope === "full") {
      // Arbitrary folder names are only safe to replace in the folder they came from.
      if (!marker.gameDir || !samePath(marker.gameDir, target)) {
        throw new ValidationError(`该备份来自 ${marker.gameDir ?? "其他目录"}，请先把自定义游戏目录改回该位置`);
      }
      if (isBroadDir(target)) throw new ValidationError("目标目录范围过大，已中止恢复");
    }
    const excluded = nestedLauncherDirs(this.config, target);
    const selected: Array<{ entry: OpenArchive["entries"][number]; rel: string }> = [];
    for (const entry of archive.entries) {
      if (entry.fileName === CUSTOM_MARKER) continue;
      const rel = entry.fileName.startsWith(`${GAME_PREFIX}/`) ? entry.fileName.slice(GAME_PREFIX.length + 1) : "";
      if (!rel) continue;
      const top = rel.split("/")[0]!;
      if (!inGameDirScope(scope, top) || (recorded && !recorded.has(top)) || (scope === "full" && !recorded)) throw new ValidationError(`备份包含无法恢复到自定义目录的内容：${top}`);
      const dest = path.join(target, top);
      if (excluded.some((dir) => isExcludedPath([dir], dest) || isStrictlyInside(dest, dir))) {
        throw new ValidationError(`「${top}」包含启动器数据目录，已中止恢复`);
      }
      if (fs.lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new ValidationError(`「${top}」是链接目录，已中止恢复`);
      }
      selected.push({ entry, rel });
    }

    await fs.promises.mkdir(target, { recursive: true });
    // Work inside the target so the swap is a same-volume rename.
    const work = await fs.promises.mkdtemp(path.join(target, RESTORE_WORK_PREFIX));
    const staging = path.join(work, "new");
    const previous = path.join(work, "old");
    fs.mkdirSync(staging);
    fs.mkdirSync(previous);
    let keepWork = false;
    try {
      let fileEntries = 0;
      for (const { entry, rel } of selected) {
        await archive.extract(entry, staging, rel);
        if (!entry.fileName.endsWith("/")) fileEntries += 1;
      }
      await this.instances.assertIdle(instanceId);

      const moved: Array<{ from: string; to: string }> = [];
      const move = (from: string, to: string): void => {
        fs.renameSync(from, to);
        moved.push({ from, to });
      };
      try {
        for (const name of fs.readdirSync(staging)) {
          const live = path.join(target, name);
          if (fs.existsSync(live)) move(live, path.join(previous, name));
          move(path.join(staging, name), live);
        }
      } catch (err) {
        try {
          for (const { from, to } of moved.reverse()) fs.renameSync(to, from);
        } catch (rollbackError) {
          keepWork = true;
          this.logger.error({ err: rollbackError, instanceId, work }, "restore rollback failed; previous data kept");
        }
        throw err;
      }
      return fileEntries;
    } finally {
      if (!keepWork) {
        await fs.promises.rm(work, { recursive: true, force: true }).catch((err: unknown) => {
          this.logger.warn({ err, instanceId, work }, "failed to remove restore work directory");
        });
      }
    }
  }

  private async restoreDefault(instanceId: string, backupId: string, archive: OpenArchive, target: string): Promise<number> {
    if (nestedLauncherDirs(this.config, target).length > 0) {
      throw new ValidationError("实例目录内包含启动器数据目录，已中止恢复");
    }
    let fileEntries = 0;
    const staging = path.join(
      this.config.instancesDir,
      `.restore-${instanceId}-${crypto.randomUUID()}`,
    );
    assertInside(this.config.instancesDir, staging);
    fs.mkdirSync(staging, { recursive: true });
    try {
      for (const entry of archive.entries) {
        await archive.extract(entry, staging, entry.fileName);
        if (!entry.fileName.endsWith("/")) fileEntries += 1;
      }
      await this.instances.assertIdle(instanceId);
    } catch (err) {
      try {
        fs.rmSync(staging, { recursive: true, force: true });
      } catch {
        /* best-effort cleanup of the staging directory */
      }
      throw err;
    }

    // Swap the prepared tree into place. The previous tree is retained until
    // the replacement rename succeeds, so a failed restore leaves it intact.
    const previous = path.join(
      this.config.instancesDir,
      `.restore-old-${instanceId}-${crypto.randomUUID()}`,
    );
    assertInside(this.config.instancesDir, previous);
    const hadPrevious = fs.existsSync(target);
    if (hadPrevious) {
      try {
        fs.renameSync(target, previous);
      } catch (err) {
        try {
          fs.rmSync(staging, { recursive: true, force: true });
        } catch {
          /* best-effort cleanup */
        }
        throw err;
      }
    }
    try {
      fs.renameSync(staging, target);
    } catch (err) {
      if (hadPrevious && !fs.existsSync(target) && fs.existsSync(previous)) {
        try {
          fs.renameSync(previous, target);
        } catch (rollbackError) {
          this.logger.error({ err: rollbackError, instanceId, backupId }, "restore rollback failed");
        }
      }
      try {
        fs.rmSync(staging, { recursive: true, force: true });
      } catch {
        /* best-effort cleanup */
      }
      throw err;
    }
    if (hadPrevious) {
      try {
        fs.rmSync(previous, { recursive: true, force: true });
      } catch (err) {
        this.logger.warn({ err, instanceId, backupId }, "failed to remove previous instance tree after restore");
      }
    }

    return fileEntries;
  }

  async remove(instanceId: string, backupId: string): Promise<void> {
    const row = await this.requireBackup(backupId);
    if (row.instanceId !== instanceId) throw new NotFoundError("Backup", backupId);
    const src = this.backupPath(row);
    await fs.promises.rm(src, { force: true });
    await this.db.client.instanceBackup.delete({ where: { id: backupId } });
    this.bus.publish(Events.INSTANCE_UPDATED, { id: row.instanceId, action: "backup.deleted" }, row.instanceId);
  }

  private async requireBackup(id: string): Promise<BackupRow> {
    const row = await this.db.client.instanceBackup.findUnique({ where: { id } });
    if (!row) throw new NotFoundError("Backup", id);
    return row as unknown as BackupRow;
  }

  private backupsRoot(instanceId: string): string {
    const dir = path.join(this.config.backupsDir, instanceId);
    assertInside(this.config.backupsDir, dir);
    return dir;
  }

  private backupPath(row: { instanceId: string; fileName: string }): string {
    const p = path.join(this.config.backupsDir, row.instanceId, row.fileName);
    assertInside(this.config.backupsDir, p);
    return p;
  }

  private toDto(row: {
    id: string;
    instanceId: string;
    kind: string;
    label: string | null;
    fileName: string;
    sizeBytes: bigint | number;
    fileCount: number;
    createdAt: Date;
  }): BackupDto {
    return {
      id: row.id,
      instanceId: row.instanceId,
      kind: row.kind,
      label: row.label,
      fileName: row.fileName,
      sizeBytes: Number(row.sizeBytes),
      fileCount: row.fileCount,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

function sanitizeLabel(label: string): string {
  const cleaned = label.replace(/[^a-zA-Z0-9\u4e00-\u9fa5._-]/g, "_").slice(0, 48);
  return cleaned || "backup";
}

function stamp(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function isAutomaticBackup(row: { kind: string; label: string | null }): boolean {
  return row.kind === "auto" || row.kind === "prelaunch" || row.kind === "postlaunch" ||
    (row.kind === "manual" && row.label === "auto-launch");
}
