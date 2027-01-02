import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config/env.js";
import type { Logger } from "../config/logger.js";
import type { Database } from "../infrastructure/database/database.js";
import { CONTENT_DIRS, MOD_DISABLED_SUFFIX, type ContentKind } from "../core/content/content-types.js";
import { externalGameDir, isStrictlyInside, MIGRATE_WORK_PREFIX, samePath } from "../utils/game-dir.js";

/**
 * One-time move of content that older releases wrote into an instance's
 * default `.minecraft` even though the instance used a custom game directory.
 * Only launcher-managed content moves. Saves, settings and screenshots the
 * player made before switching directories stay where they were.
 */

/** Kept outside instance dirs so restore, export and duplicate never touch it. */
const STATE_FILE = "content-migration.json";

function loadDone(file: string): Set<string> {
  if (!fs.existsSync(file)) return new Set();
  return new Set(JSON.parse(fs.readFileSync(file, "utf8")) as string[]);
}

function saveDone(file: string, done: Set<string>): void {
  const tmp = `${file}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify([...done]));
  fs.renameSync(tmp, file);
}

/** Folders whose children are independent items and may be merged one by one. */
const MERGEABLE = new Set([...Object.values(CONTENT_DIRS), "saves"]);

export interface MigrationReport {
  moved: string[];
  conflicts: string[];
  failed: string[];
}

type Db = Database["client"];

function lstat(p: string): fs.Stats | undefined {
  return fs.lstatSync(p, { throwIfNoEntry: false });
}

async function digest(file: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function sameFile(a: string, b: string): Promise<boolean> {
  const [sa, sb] = [lstat(a), lstat(b)];
  if (!sa?.isFile() || !sb?.isFile() || sa.size !== sb.size) return false;
  return (await digest(a)) === (await digest(b));
}

function containsLink(p: string): boolean {
  const stat = fs.lstatSync(p);
  if (stat.isSymbolicLink()) return true;
  return stat.isDirectory() && fs.readdirSync(p).some((name) => containsLink(path.join(p, name)));
}

function assertFree(dest: string): void {
  if (lstat(dest)) throw Object.assign(new Error(`exists: ${dest}`), { code: "EEXIST" });
}

/** Moves without overwriting; across volumes the copy is completed before the source goes. */
async function moveNoClobber(src: string, dest: string): Promise<void> {
  assertFree(dest);
  try {
    await fs.promises.rename(src, dest);
    return;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
  }
  const tmp = path.join(path.dirname(dest), `${MIGRATE_WORK_PREFIX}${crypto.randomUUID()}`);
  try {
    await fs.promises.cp(src, tmp, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    assertFree(dest);
    await fs.promises.rename(tmp, dest);
  } catch (err) {
    await fs.promises.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
  await fs.promises.rm(src, { recursive: true, force: true });
}

function activeName(name: string): string {
  return name.endsWith(MOD_DISABLED_SUFFIX) ? name.slice(0, -MOD_DISABLED_SUFFIX.length) : name;
}

/** The tracked record described the file left behind, so it must not apply to the other one. */
async function dropTracking(db: Db, instanceId: string, rel: string): Promise<void> {
  const [top, name] = rel.split("/");
  if (!top || !name) return;
  if (top === "saves") {
    const rows = await db.installedContent.findMany({ where: { instanceId, type: { in: ["world", "datapack"] } } });
    const ids = rows.filter((row) => row.type === "world" ? row.fileName === name : row.fileName.startsWith(`${name}/`)).map((row) => row.id);
    if (ids.length > 0) await db.installedContent.deleteMany({ where: { id: { in: ids } } });
    return;
  }
  const kind = (Object.keys(CONTENT_DIRS) as ContentKind[]).find((k) => CONTENT_DIRS[k] === top);
  if (!kind) return;
  const fileName = kind === "mod" ? activeName(name) : name;
  await db.installedContent.deleteMany({ where: { instanceId, type: kind === "shaderpack" ? "shader" : kind, fileName } });
  await db.contentOverride.deleteMany({ where: { instanceId, kind, fileName } });
}

async function migrateInstance(db: Db, instanceId: string, from: string, to: string, report: MigrationReport, logger: Logger): Promise<void> {
  const conflict = async (rel: string): Promise<void> => {
    if (await sameFile(path.join(from, rel), path.join(to, rel))) return;
    report.conflicts.push(rel);
    await dropTracking(db, instanceId, rel);
  };

  const visit = async (rel: string): Promise<void> => {
    const src = path.join(from, rel);
    const dest = path.join(to, rel);
    const name = path.basename(rel);
    try {
      if (name.startsWith(".content-import-") || name.startsWith(".market-") || name.startsWith(".import-")) return;
      const stat = fs.lstatSync(src);
      if (stat.isSymbolicLink()) return;
      const existing = lstat(dest);
      if (existing) return await conflict(rel);
      if (rel.startsWith("mods/")) {
        const active = activeName(name);
        const twin = active === name ? name + MOD_DISABLED_SUFFIX : active;
        if (lstat(path.join(to, "mods", twin))) return await conflict(rel);
      }
      if (containsLink(src)) return await conflict(rel);
      await moveNoClobber(src, dest);
      report.moved.push(rel);
    } catch (err) {
      report.failed.push(rel);
      logger.warn({ err, instanceId, rel }, "content migration failed for entry");
    }
  };

  const installed = await db.installedContent.findMany({ where: { instanceId, type: { in: ["world", "datapack"] } } });
  const worlds = new Set(installed.filter((row) => row.type === "world").map((row) => row.fileName));
  const packWorlds = new Set(installed.filter((row) => row.type === "datapack").map((row) => row.fileName.split("/")[0]!));

  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (!MERGEABLE.has(entry.name) || !entry.isDirectory()) continue;
    const top = entry.name;
    const src = path.join(from, top);
    const dest = path.join(to, top);
    try {
      let children = fs.readdirSync(src);
      if (top === "saves") {
        for (const world of packWorlds) if (!worlds.has(world)) await dropTracking(db, instanceId, `saves/${world}`);
        children = children.filter((child) => worlds.has(child));
      }
      if (children.length === 0) continue;
      const existing = lstat(dest);
      if (existing && !existing.isDirectory()) {
        report.conflicts.push(top);
        continue;
      }
      if (!existing) await fs.promises.mkdir(dest);
      for (const child of children) await visit(`${top}/${child}`);
      if (fs.readdirSync(src).length === 0) fs.rmdirSync(src);
    } catch (err) {
      report.failed.push(top);
      logger.warn({ err, instanceId, rel: top }, "content migration failed for entry");
    }
  }
}

export async function migrateLegacyContent(config: AppConfig, db: Db, logger: Logger): Promise<Map<string, MigrationReport>> {
  const reports = new Map<string, MigrationReport>();
  const rows = await db.instance.findMany({ select: { id: true, customGameDir: true } });
  const stateFile = path.join(config.dataDir, STATE_FILE);
  const done = loadDone(stateFile);
  const before = done.size;
  for (const row of rows) {
    try {
      if (done.has(row.id)) continue;
      const to = externalGameDir(config, row.id, row);
      const root = path.join(config.instancesDir, row.id);
      const from = path.join(root, ".minecraft");
      // Settled once per instance: content created later in the default dir stays there.
      if (!to || !lstat(from)?.isDirectory()) {
        done.add(row.id);
        continue;
      }
      if (!lstat(to)?.isDirectory() && !fs.statSync(to, { throwIfNoEntry: false })?.isDirectory()) {
        logger.warn({ instanceId: row.id, to }, "custom game dir unavailable; content migration postponed");
        continue;
      }
      const [realFrom, realTo] = [fs.realpathSync.native(from), fs.realpathSync.native(to)];
      if (samePath(realFrom, realTo) || isStrictlyInside(realFrom, realTo) || isStrictlyInside(realTo, realFrom)) {
        done.add(row.id);
        continue;
      }

      const report: MigrationReport = { moved: [], conflicts: [], failed: [] };
      await migrateInstance(db, row.id, from, to, report, logger);
      reports.set(row.id, report);
      if (report.moved.length > 0) logger.info({ instanceId: row.id, to, moved: report.moved.length }, "migrated content to custom game dir");
      if (report.conflicts.length > 0) logger.warn({ instanceId: row.id, from, conflicts: report.conflicts }, "conflicting content left in default game dir");
      // Conflicts are final; transient failures are retried on the next start.
      if (report.failed.length === 0) done.add(row.id);
    } catch (err) {
      logger.warn({ err, instanceId: row.id }, "content migration failed");
    }
  }
  if (done.size !== before) saveDone(stateFile, done);
  return reports;
}
