import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { Database } from "../../infrastructure/database/database.js";
import { EventBus, Events } from "../../websocket/events.js";
import { InstanceService } from "../../services/instance-service.js";
import { DownloadError, ValidationError } from "../../errors/index.js";
import { redactProcessLine } from "../process/log-redaction.js";
import { ExtractBudget } from "../../utils/zip-safety.js";
import { resolveInside } from "../../utils/paths.js";
import { customGameDirOf, effectiveGameDir } from "../../utils/game-dir.js";
import { DownloadManager } from "../download/download-manager.js";
import { MarketService } from "../market/market-service.js";
import type {
  MarketContentType,
  MarketItemSummary,
  MarketProviderId,
} from "../market/models/market-item.js";
import type { MarketVersion } from "../market/models/market-version.js";
import {
  ContentEntry,
  ContentKind,
  CONTENT_DIRS,
  MOD_DISABLED_SUFFIX,
} from "./content-types.js";

/** How an entry's enabled state is determined. */
type EnableSource = "filename" | "override";

const ENABLE_SOURCE: Record<ContentKind, EnableSource> = {
  // Mods disable by renaming to "<name>.jar.disabled"; Minecraft only loads `.jar`.
  mod: "filename",
  // Resource/shader packs have no universal rename convention, so we persist an
  // explicit user override and mirror it into the game's own config
  // (options.txt resourcePacks / iris.properties) so toggles take effect in-game.
  resourcepack: "override",
  shaderpack: "override",
};

/**
 * Instance content management (mods / resource packs / shader packs).
 *
 * The source of truth is the filesystem under the instance's `.minecraft`;
 * the `contentOverride` table only stores user overrides for kinds that have no
 * filename convention. Every mutation publishes a `content.changed` event so
 * connected clients can refresh.
 */
/** Maps a market content type to an instance content folder (modpacks are not a drop-in file and are unsupported). */
export const MARKET_TYPE_TO_KIND: Partial<Record<MarketContentType, ContentKind>> = {
  mod: "mod",
  resourcepack: "resourcepack",
  shader: "shaderpack",
};

/** Market types that can be installed as a single drop-in file into an instance. */
export const MARKET_INSTALLABLE_TYPES: readonly MarketContentType[] = Object.keys(MARKET_TYPE_TO_KIND) as MarketContentType[];

/** Types that install through a dedicated world/datapack path instead of a content folder. */
export const MARKET_WORLD_TYPES: readonly MarketContentType[] = ["datapack", "world"];

/** Everything except modpacks can be installed into an existing instance. */
export const MARKET_DIRECT_INSTALL_TYPES: readonly MarketContentType[] = [
  ...MARKET_INSTALLABLE_TYPES,
  ...MARKET_WORLD_TYPES,
];

const MARKET_KIND_EXTENSIONS: Partial<Record<ContentKind, string>> = {
  mod: "jar",
  resourcepack: "zip",
  shaderpack: "zip",
};

export interface MarketInstallResult {
  instanceId: string;
  projectId: string;
  projectName: string;
  type: MarketContentType;
  kind: ContentKind | "datapack" | "world";
  fileName: string;
  versionName: string;
  installed: string[];
}

/** A world save that can receive a data pack. */
export interface WorldEntry {
  name: string;
  sizeBytes: number;
  lastModified: string;
  /** Number of .zip data packs currently in <world>/datapacks. */
  datapackCount: number;
}

/** A PNG screenshot in <gameDir>/screenshots. */
export interface ScreenshotEntry {
  name: string;
  sizeBytes: number;
  lastModified: string;
}

export interface MarketInstalledEntry {
  projectId: string;
  provider: MarketProviderId;
  name: string;
  type: string;
  versionName: string;
  fileUrl: string;
  fileName: string;
  enabled: boolean;
  installedAt: string;
}

export interface MarketUpdateEntry {
  projectId: string;
  provider: MarketProviderId;
  name: string;
  type: string;
  fileName: string;
  versionId: string;
  currentVersionName: string;
  latestVersionId: string;
  latestVersionName: string;
}

type MarketDbClient = Pick<Database["client"], "marketItem" | "marketVersion" | "contentDependency" | "installedContent" | "contentOverride">;

// Same ordering as String#localeCompare without per-call setup.
const collator = new Intl.Collator();
const byFileName = (a: { fileName: string }, b: { fileName: string }): number => collator.compare(a.fileName, b.fileName);

export class ContentManager {
  private readonly marketLocks = new Map<string, Promise<void>>();

  private async withMarketLock<T>(instanceId: string, action: () => Promise<T>): Promise<T> {
    const previous = this.marketLocks.get(instanceId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    this.marketLocks.set(instanceId, current);
    await previous;
    try { return await action(); }
    finally {
      release();
      if (this.marketLocks.get(instanceId) === current) this.marketLocks.delete(instanceId);
    }
  }

  constructor(
    private readonly config: AppConfig,
    private readonly db: Database,
    private readonly instances: InstanceService,
    private readonly bus: EventBus,
    private readonly logger: Logger,
    private readonly downloads: DownloadManager,
    private readonly market: MarketService,
  ) {}

  /** Custom game dirs seen by the latest lookup; every entry point loads first. */
  private readonly customDirs = new Map<string, string>();

  private async loadInstance(instanceId: string) {
    const row = await this.instances.require(instanceId);
    const custom = customGameDirOf(row);
    if (custom) this.customDirs.set(instanceId, custom);
    else this.customDirs.delete(instanceId);
    return row;
  }

  private gameDir(instanceId: string): string {
    return effectiveGameDir(this.instances, instanceId, { customGameDir: this.customDirs.get(instanceId) ?? null });
  }

  contentDir(instanceId: string, kind: ContentKind): string {
    const dir = path.join(this.gameDir(instanceId), CONTENT_DIRS[kind]);
    return dir;
  }

  async list(instanceId: string, kind: ContentKind): Promise<ContentEntry[]> {
    await this.loadInstance(instanceId);
    const dir = this.contentDir(instanceId, kind);

    if (ENABLE_SOURCE[kind] === "filename") return this.listRenameBased(kind, dir);
    return this.listOverrideBased(instanceId, kind, dir);
  }

  /** Number of entries list() would return for mods, without stat or sorting. */
  async countMods(instanceId: string): Promise<number> {
    await this.loadInstance(instanceId);
    let names: string[];
    try {
      names = fs.readdirSync(this.contentDir(instanceId, "mod"));
    } catch {
      return 0;
    }
    const suffix = `.${this.jarExtension("mod")}`;
    const bases = new Set<string>();
    for (const name of names) {
      if (name.endsWith(suffix)) bases.add(name);
      else if (name.endsWith(suffix + MOD_DISABLED_SUFFIX)) bases.add(name.slice(0, -MOD_DISABLED_SUFFIX.length));
    }
    return bases.size;
  }

  async setEnabled(
    instanceId: string,
    kind: ContentKind,
    fileName: string,
    enabled: boolean,
  ): Promise<void> {
    await this.loadInstance(instanceId);
    const safe = assertSafeFileName(fileName);

    if (ENABLE_SOURCE[kind] === "filename") {
      this.toggleRename(kind, this.contentDir(instanceId, kind), safe, enabled);
    } else {
      await this.upsertOverride(instanceId, kind, safe, enabled);
      await this.syncInGameSelection(instanceId, kind, safe, enabled);
    }
    const marketType = Object.entries(MARKET_TYPE_TO_KIND).find(([, value]) => value === kind)?.[0];
    if (marketType) await this.db.client.installedContent.updateMany({
      where: { instanceId, type: marketType, fileName: ENABLE_SOURCE[kind] === "filename" ? toActiveName(safe, this.jarExtension(kind)) : safe }, data: { enabled },
    });
    this.publishChanged(instanceId, kind);
  }

  async remove(instanceId: string, kind: ContentKind, fileName: string): Promise<void> {
    await this.loadInstance(instanceId);
    const safe = assertSafeFileName(fileName);
    const dir = this.contentDir(instanceId, kind);

    if (ENABLE_SOURCE[kind] === "filename") {
      // Remove both the active (`x.jar`) and disabled (`x.jar.disabled`) variants.
      const active = toActiveName(safe, this.jarExtension(kind));
      for (const variant of [active, active + MOD_DISABLED_SUFFIX]) {
        await fs.promises.rm(path.join(dir, variant), { force: true });
      }
    } else {
      await fs.promises.rm(path.join(dir, safe), { force: true });
      await this.db.client.contentOverride.deleteMany({
        where: { instanceId, kind, fileName: safe, worldName: "" },
      });
      await this.syncInGameSelection(instanceId, kind, safe, false);
    }
    const marketType = Object.entries(MARKET_TYPE_TO_KIND).find(([, value]) => value === kind)?.[0];
    if (marketType) await this.db.client.installedContent.deleteMany({
      where: { instanceId, type: marketType, fileName: ENABLE_SOURCE[kind] === "filename" ? toActiveName(safe, this.jarExtension(kind)) : safe },
    });
    this.publishChanged(instanceId, kind);
  }

  /** Absolute directory (validated inside the instance sandbox) for "reveal in folder". */
  async reveal(instanceId: string, kind: ContentKind): Promise<string> {
    await this.loadInstance(instanceId);
    return this.contentDir(instanceId, kind);
  }

  /**
   * Streams an uploaded file into the content folder for the given instance.
   * Rejects path-traversal names and files whose extension does not match the
   * kind, and refuses to silently overwrite an existing entry.
   */
  async import(
    instanceId: string,
    kind: ContentKind,
    originalFileName: string,
    source: Readable,
  ): Promise<string> {
    await this.loadInstance(instanceId);
    // Strip any client-supplied directory prefix before validating.
    const safe = assertSafeFileName(path.basename(originalFileName.trim() || "upload"));
    this.assertExtension(kind, safe);

    const dir = this.contentDir(instanceId, kind);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, safe);
    if (fs.existsSync(dest) || (kind === "mod" && fs.existsSync(dest + MOD_DISABLED_SUFFIX))) {
      throw new ValidationError(`Content file already exists: ${safe}`);
    }

    // Stage incomplete uploads outside the visible content list; link publishes
    // atomically without replacing an existing file, including concurrent uploads.
    const staging = await fs.promises.mkdtemp(path.join(dir, ".content-import-"));
    try {
      const staged = path.join(staging, "upload");
      await pipeline(source, fs.createWriteStream(staged, { flags: "wx" }));
      if (kind === "mod" && fs.existsSync(dest + MOD_DISABLED_SUFFIX)) {
        throw new ValidationError(`Content file already exists: ${safe}`);
      }
      try {
        await fs.promises.link(staged, dest);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "EEXIST") {
          throw new ValidationError(`Content file already exists: ${safe}`);
        }
        throw err;
      }
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true });
    }
    this.publishChanged(instanceId, kind);
    return safe;
  }

  // -------------------------------------------------------- market install

  /**
   * Downloads a marketplace release into the instance's content folder and
   * records an InstalledContent row (plus the MarketItem/MarketVersion rows it
   * references). Required dependencies with a resolvable version are installed
   * into the same folder too. Modpacks are not expressible as a
   * single drop-in file and are rejected.
   */
  async installMarket(
    instanceId: string,
    provider: MarketProviderId,
    projectId: string,
    versionId: string,
    opts: { worldName?: string; type?: MarketContentType } = {},
  ): Promise<MarketInstallResult> {
    return this.withMarketLock(instanceId, () => this.installMarketUnlocked(instanceId, provider, projectId, versionId, opts));
  }

  private async installMarketUnlocked(
    instanceId: string, provider: MarketProviderId, projectId: string, versionId: string,
    opts: { worldName?: string; type?: MarketContentType },
  ): Promise<MarketInstallResult> {
    const instance = await this.loadInstance(instanceId);
    const project = await this.market.project(provider, projectId);
    if (project.type === "modpack") {
      throw new ValidationError("Modpacks create a new instance; use the modpack install endpoint");
    }
    const versions = await this.market.versions(provider, projectId);
    const version = versions.find((v) => v.id === versionId);
    if (!version) throw new ValidationError(`Market version '${versionId}' not found`);
    // Projects shipping both a mod and a data pack are classified as mods; a
    // data pack release (or an explicit request) still installs into a world.
    const asDatapack = project.type === "datapack" ||
      (project.type === "mod" && (version.loaders ?? []).includes("datapack") &&
        (opts.type === "datapack" || Boolean(opts.worldName) || !version.loaders.includes(instance.loader)));
    this.assertMarketCompatible(instance, asDatapack ? "datapack" : project.type, version);

    if (asDatapack) {
      const result = await this.installDatapack(instanceId, provider, project, version, opts.worldName);
      this.publishChanged(instanceId, "datapack");
      return result;
    }
    if (project.type === "world") {
      const result = await this.installWorld(instanceId, provider, project, version);
      this.publishChanged(instanceId, "world");
      return result;
    }

    const kind = MARKET_TYPE_TO_KIND[project.type];
    if (!kind) {
      throw new ValidationError(
        `Market type '${project.type}' can't be dropped into an instance; only ${MARKET_DIRECT_INSTALL_TYPES.join("/")} are supported`,
      );
    }
    const visited = new Map<string, string>();
    const result = await this.installVersionChain(instanceId, provider, projectId, versionId, visited);
    this.publishChanged(instanceId, result.kind);
    return result;
  }

  private assertMarketCompatible(
    instance: { minecraftVersion: string; loader: string }, type: MarketContentType, version: MarketVersion,
  ): void {
    if (!version.minecraftVersions.includes(instance.minecraftVersion)) {
      throw new ValidationError(`Version '${version.versionName}' is not compatible with Minecraft ${instance.minecraftVersion}`);
    }
    const loaders = version.loaders ?? (version.loader ? [version.loader] : []);
    if (type === "mod" && !loaders.includes(instance.loader)) {
      throw new ValidationError(`Version '${version.versionName}' is not compatible with loader ${instance.loader}`);
    }
  }

  private async installVersionChain(
    instanceId: string, provider: MarketProviderId, projectId: string, versionId: string, visited: Map<string, string>,
    isDependency = false,
  ): Promise<MarketInstallResult> {
    const key = `${provider}:${projectId}`;
    const previousVersion = visited.get(key);
    if (previousVersion && previousVersion !== versionId) {
      throw new ValidationError(`Conflicting required versions of '${projectId}'`);
    }
    if (previousVersion) return this.skeleton(instanceId, provider, projectId, versionId);
    visited.set(key, versionId);
    const project = await this.market.project(provider, projectId);
    const kind = MARKET_TYPE_TO_KIND[project.type];
    if (!kind) throw new ValidationError(`Unsupported dependency type '${project.type}'`);
    const version = (await this.market.versions(provider, projectId)).find((v) => v.id === versionId);
    if (!version) throw new ValidationError(`Market version '${versionId}' not found`);
    this.assertMarketCompatible(await this.loadInstance(instanceId), project.type, version);

    const item = await this.db.client.marketItem.findUnique({ where: { provider_externalId: { provider, externalId: project.id } } });
    const trackedRows: Array<{ id: string; versionId: string; fileName: string; type?: string }> = item
      ? await this.db.client.installedContent.findMany({ where: { instanceId, marketItemId: item.id } }) : [];
    const oldRows = trackedRows.filter((row) => row.type !== "datapack");
    let alreadyInstalled: string | null = null;
    for (const row of oldRows) {
      const existingVersion = await this.db.client.marketVersion.findUnique({ where: { id: row.versionId } });
      const dir = this.contentDir(instanceId, kind);
      if (existingVersion?.fileUrl === version.fileUrl &&
          (fs.existsSync(path.join(dir, row.fileName)) || fs.existsSync(path.join(dir, row.fileName + MOD_DISABLED_SUFFIX)))) {
        if (isDependency) {
          const entry = (await this.list(instanceId, kind)).find((file) => file.fileName === row.fileName);
          if (entry && !entry.enabled) throw new ValidationError(`Required dependency '${project.name}' is disabled in this instance`);
        }
        alreadyInstalled = row.fileName;
        break;
      }
    }

    // Resolve dependencies before replacing the project's previous version.
    let installed: string[] = [];
    for (const dep of version.dependencies) {
      if (dep.type !== "required") continue;
      let depId = dep.dependencyId;
      let depVersion = dep.versionId;
      if (!depId && depVersion) depId = (await this.market.version(provider, depVersion)).itemId;
      if (!depId) throw new ValidationError(`Cannot resolve a required dependency of '${project.name}'`);
      if (!depVersion) {
        const depProject = await this.market.project(provider, depId);
        const instance = await this.loadInstance(instanceId);
        depVersion = (await this.market.versions(provider, depId)).find((candidate) => {
          try { this.assertMarketCompatible(instance, depProject.type, candidate); return true; }
          catch { return false; }
        })?.id ?? null;
      }
      if (!depVersion) throw new ValidationError(`No compatible version of required dependency '${depId}'`);
      const result = await this.installVersionChain(instanceId, provider, depId, depVersion, visited, true);
      installed = installed.concat(result.installed);
    }

    if (alreadyInstalled) return { instanceId, projectId, projectName: project.name, type: project.type, kind,
      fileName: alreadyInstalled, versionName: version.versionName, installed };

    const dir = this.contentDir(instanceId, kind);
    fs.mkdirSync(dir, { recursive: true });
    const staging = await fs.promises.mkdtemp(path.join(dir, ".market-install-"));
    const backups: Array<{ original: string; backup: string }> = [];
    let destination: string | null = null;
    let moved = false;
    let committed = false;
    let preserveStaging = false;
    try {
      const fileName = await this.downloadMarketFile(instanceId, kind, version, staging);
      // Replacing a disabled mod must not silently switch it back on.
      const keepDisabled = !isDependency && ENABLE_SOURCE[kind] === "filename" &&
        oldRows.some((row) => fs.existsSync(path.join(dir, row.fileName + MOD_DISABLED_SUFFIX))) &&
        !oldRows.some((row) => fs.existsSync(path.join(dir, row.fileName)));
      const finalName = keepDisabled ? fileName + MOD_DISABLED_SUFFIX : fileName;
      destination = path.join(dir, finalName);
      const tracked = new Set(oldRows.flatMap((row) => [row.fileName, row.fileName + MOD_DISABLED_SUFFIX]));
      if (fs.existsSync(destination) && !tracked.has(finalName)) {
        throw new ValidationError(`Already installed '${fileName}' in this instance`);
      }
      for (const row of oldRows) {
        for (const name of [row.fileName, row.fileName + MOD_DISABLED_SUFFIX]) {
          const original = path.join(dir, name);
          if (!fs.existsSync(original) || backups.some((entry) => entry.original === original)) continue;
          const backup = path.join(staging, `backup-${backups.length}`);
          await fs.promises.rename(original, backup);
          backups.push({ original, backup });
        }
      }
      await fs.promises.rename(path.join(staging, fileName), destination);
      moved = true;
      await this.db.client.$transaction(async (tx: MarketDbClient) => {
        const versionRow = await this.upsertMarketRecords(provider, project, version, fileName, tx);
        for (const row of oldRows) await tx.installedContent.delete({ where: { id: row.id } });
        if (ENABLE_SOURCE[kind] === "override") {
          await tx.contentOverride.deleteMany({ where: {
            instanceId, kind, worldName: "", fileName: { in: [...oldRows.map((row) => row.fileName), fileName] },
          } });
        }
        await tx.installedContent.create({ data: {
          instanceId, marketItemId: versionRow.itemId, versionId: versionRow.id,
          type: project.type, fileName, enabled: !keepDisabled,
        } });
      });
      committed = true;
      if (ENABLE_SOURCE[kind] === "override") {
        await this.syncInGameSelection(instanceId, kind, fileName, true);
      }
      this.publishChanged(instanceId, kind);
      return { instanceId, projectId, projectName: project.name, type: project.type, kind,
        fileName, versionName: version.versionName, installed: [fileName, ...installed] };
    } catch (err) {
      if (!committed) {
        try {
          if (destination && moved) await fs.promises.rm(destination, { force: true });
          for (const { original, backup } of backups.reverse()) await fs.promises.rename(backup, original);
        } catch (restoreError) {
          preserveStaging = true;
          throw new Error(`Market install failed and backup restoration failed; backups retained in ${staging}: ${String(restoreError)}`, { cause: err });
        }
      }
      throw err;
    } finally {
      if (!preserveStaging) await fs.promises.rm(staging, { recursive: true, force: true });
    }
  }

  /** Log files in an instance's logs directory (latest.log first). */
  async listGameLogs(instanceId: string): Promise<ScreenshotEntry[]> {
    await this.loadInstance(instanceId);
    const dir = path.join(this.gameDir(instanceId), "logs");
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { return []; }
    const out: ScreenshotEntry[] = [];
    for (const entry of entries) {
      const lower = entry.name.toLowerCase();
      if (!entry.isFile() || (!(lower.endsWith(".log") || lower.endsWith(".log.gz"))) || entry.name.startsWith(".")) continue;
      try {
        const stat = fs.statSync(path.join(dir, entry.name));
        out.push({
          name: entry.name,
          sizeBytes: stat.size,
          lastModified: new Date(stat.mtimeMs).toISOString(),
        });
      } catch { /* vanished */ }
    }
    const isLatest = (name: string): boolean => name === "latest.log";
    return out.sort((a, b) => {
      if (isLatest(a.name) !== isLatest(b.name)) return isLatest(a.name) ? -1 : 1;
      return collator.compare(b.lastModified, a.lastModified);
    });
  }

  /** Absolute path of a game log file after validating the name. */
  async gameLogPath(instanceId: string, name: string): Promise<string> {
    await this.loadInstance(instanceId);
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._\-]{0,128}\.log(\.gz)?$/i.test(name)) {
      throw new ValidationError("日志文件名无效");
    }
    const dir = path.join(this.gameDir(instanceId), "logs");
    const resolved = resolveInside(dir, name);
    if (!fs.existsSync(resolved)) throw new ValidationError("日志不存在");
    return resolved;
  }

  /** Game options.txt for the instance (key=value lines). */
  async readGameOptions(instanceId: string): Promise<{ exists: boolean; entries: Array<{ key: string; value: string }> }> {
    await this.loadInstance(instanceId);
    const file = path.join(this.gameDir(instanceId), "options.txt");
    let raw: string;
    try { raw = await fs.promises.readFile(file, "utf8"); }
    catch { return { exists: false, entries: [] }; }
    const entries: Array<{ key: string; value: string }> = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf(":");
      if (idx <= 0) continue;
      entries.push({ key: line.slice(0, idx), value: line.slice(idx + 1) });
    }
    return { exists: true, entries };
  }

  /** Replace options.txt with validated key:value entries. */
  async writeGameOptions(instanceId: string, entries: Array<{ key: string; value: string }>): Promise<{ count: number }> {
    await this.loadInstance(instanceId);
    await this.instances.assertIdle(instanceId);
    const clean: Array<{ key: string; value: string }> = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      if (!/^[A-Za-z0-9_.-]{1,120}$/.test(entry.key)) throw new ValidationError(`无效的选项名：${entry.key}`);
      if (entry.value.includes("\n") || entry.value.includes("\r")) throw new ValidationError(`无效的选项值：${entry.key}`);
      if (entry.value.length > 4096) throw new ValidationError(`选项值过长：${entry.key}`);
      if (seen.has(entry.key)) throw new ValidationError(`重复的选项：${entry.key}`);
      seen.add(entry.key);
      clean.push(entry);
    }
    if (clean.length > 5000) throw new ValidationError("选项数量过多");
    const dir = this.gameDir(instanceId);
    const file = path.join(dir, "options.txt");
    const tmp = path.join(dir, `.options.${process.pid}.${Date.now()}.tmp`);
    const body = clean.map((e) => `${e.key}:${e.value}`).join("\n") + (clean.length > 0 ? "\n" : "");
    await fs.promises.writeFile(tmp, body, "utf8");
    await fs.promises.rename(tmp, file);
    return { count: clean.length };
  }

  /**
   * Re-applies the launcher's resource/shader pack selections to the game's own
   * configuration (options.txt / iris.properties). Called before every launch:
   * the game rewrites those files on exit, which would otherwise drop toggles
   * made while it was running.
   */
  async applyPackSelections(instanceId: string): Promise<void> {
    await this.loadInstance(instanceId);
    const [overrides, installed] = await Promise.all([
      this.db.client.contentOverride.findMany({ where: { instanceId, worldName: "" } }),
      this.db.client.installedContent.findMany({
        where: { instanceId, type: { in: ["resourcepack", "shader"] } },
      }),
    ]);
    // Market installs track their state in installedContent; manual toggles in
    // contentOverride. Merge both (override wins) into per-kind selections.
    const resource = new Map<string, boolean>();
    const shader = new Map<string, boolean>();
    for (const row of installed) {
      if (row.type === "resourcepack") resource.set(row.fileName, row.enabled);
      else if (row.type === "shader") shader.set(row.fileName, row.enabled);
    }
    for (const row of overrides) {
      if (row.kind === "resourcepack") resource.set(row.fileName, row.enabled);
      else if (row.kind === "shaderpack") shader.set(row.fileName, row.enabled);
    }
    if (resource.size > 0) {
      await this.syncResourcePackOptions(
        instanceId,
        [...resource].map(([fileName, enabled]) => ({ fileName, enabled })),
      );
    }
    await this.syncShaderSelectionAtLaunch(
      instanceId,
      [...shader].map(([fileName, enabled]) => ({ fileName, enabled })),
    );
  }

  /** Best-effort mirror of a single toggle into the game's configuration. */
  private async syncInGameSelection(
    instanceId: string,
    kind: ContentKind,
    fileName: string,
    enabled: boolean,
  ): Promise<void> {
    try {
      if (kind === "resourcepack") {
        await this.syncResourcePackOptions(instanceId, [{ fileName, enabled }]);
      } else if (kind === "shaderpack") {
        await this.syncShaderPackConfig(instanceId, fileName, enabled);
      }
    } catch (err) {
      this.logger.warn({ err, instanceId, kind, fileName }, "in-game pack selection sync failed");
    }
  }

  /**
   * Reconciles the `resourcePacks` list in options.txt with the requested
   * changes, preserving every other line and any packs the user enabled
   * in-game that the launcher does not know about. Dangling entries whose
   * files no longer exist are dropped.
   */
  private async syncResourcePackOptions(
    instanceId: string,
    changes: Array<{ fileName: string; enabled: boolean }>,
  ): Promise<void> {
    const gameDir = this.gameDir(instanceId);
    const file = path.join(gameDir, "options.txt");
    let raw: string | null = null;
    try { raw = await fs.promises.readFile(file, "utf8"); } catch { /* fresh instance */ }
    if (raw === null && !changes.some((c) => c.enabled)) return;

    const lines = (raw ?? "").split(/\r?\n/);
    let packs: string[] = [];
    let lineIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      if (!line.startsWith("resourcePacks:")) continue;
      lineIdx = i;
      try {
        const parsed: unknown = JSON.parse(line.slice("resourcePacks:".length));
        if (Array.isArray(parsed)) packs = parsed.filter((p): p is string => typeof p === "string");
      } catch { /* malformed list: rebuild it */ }
      break;
    }
    const before = JSON.stringify(packs);
    const packDir = this.contentDir(instanceId, "resourcepack");
    packs = packs.filter((p) => !p.startsWith("file/") || fs.existsSync(path.join(packDir, p.slice(5))));
    for (const change of changes) {
      const entry = `file/${change.fileName}`;
      packs = packs.filter((p) => p !== entry);
      if (change.enabled) packs.push(entry);
    }
    if (lineIdx >= 0 && JSON.stringify(packs) === before) return;
    const value = `resourcePacks:${JSON.stringify(packs)}`;
    if (lineIdx >= 0) lines[lineIdx] = value;
    else if (lines.length > 0 && lines[lines.length - 1] === "") lines.splice(lines.length - 1, 0, value);
    else lines.push(value);
    await this.atomicWriteText(file, lines.join("\n"));
  }

  /** True when an Iris/OptiFine mod is installed (shaders need one of them). */
  private hasShaderMod(instanceId: string): boolean {
    try {
      const entries = fs.readdirSync(this.contentDir(instanceId, "mod"));
      return entries.some((name) => /\.jar$/i.test(name) && /iris|optifine/i.test(name));
    } catch {
      return false;
    }
  }

  /**
   * Mirrors a shader pack toggle into config/iris.properties. Enabling selects
   * the pack and turns shaders on; disabling only turns shaders off when the
   * disabled pack is the current selection (the selection itself is kept so
   * re-enabling restores it).
   */
  private async syncShaderPackConfig(
    instanceId: string,
    fileName: string,
    enabled: boolean,
  ): Promise<void> {
    if (!this.hasShaderMod(instanceId)) return;
    const file = path.join(this.gameDir(instanceId), "config", "iris.properties");
    const props = await this.readPropertiesFile(file);
    const updates = new Map<string, string>();
    if (enabled) {
      updates.set("shaderPack", fileName);
      updates.set("enableShaders", "true");
    } else if ((props.get("shaderPack") ?? "") === fileName) {
      updates.set("enableShaders", "false");
    } else {
      return;
    }
    await this.writePropertiesUpdates(file, updates);
  }

  /**
   * Launch-time shader reconciliation: turn shaders off when the selected pack
   * was disabled or deleted, and restore a launcher-enabled selection when the
   * game lost it (e.g. it overwrote iris.properties on exit).
   */
  private async syncShaderSelectionAtLaunch(
    instanceId: string,
    selections: Array<{ fileName: string; enabled: boolean }>,
  ): Promise<void> {
    if (!this.hasShaderMod(instanceId)) return;
    const file = path.join(this.gameDir(instanceId), "config", "iris.properties");
    const exists = fs.existsSync(file);
    const props = await this.readPropertiesFile(file);
    const current = props.get("shaderPack") ?? "";
    const packDir = this.contentDir(instanceId, "shaderpack");
    const disabled = new Set(selections.filter((s) => !s.enabled).map((s) => s.fileName));
    const currentValid = current !== "" && !disabled.has(current) && fs.existsSync(path.join(packDir, current));
    const updates = new Map<string, string>();
    if (current !== "" && !currentValid) updates.set("enableShaders", "false");
    if (!currentValid) {
      const pick = selections.find((s) => s.enabled && fs.existsSync(path.join(packDir, s.fileName)));
      if (pick) {
        updates.set("shaderPack", pick.fileName);
        updates.set("enableShaders", "true");
      }
    }
    if (updates.size === 0) return;
    // Without an existing config there is nothing to turn off.
    if (!exists && !updates.has("shaderPack")) return;
    await this.writePropertiesUpdates(file, updates);
  }

  /** Parses a Java-style .properties file (key=value, #/! comments). */
  private async readPropertiesFile(file: string): Promise<Map<string, string>> {
    let raw = "";
    try { raw = await fs.promises.readFile(file, "utf8"); } catch { /* missing file */ }
    const map = new Map<string, string>();
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
    }
    return map;
  }

  /** Updates keys in place (preserving comments/order) and appends new ones. */
  private async writePropertiesUpdates(file: string, updates: Map<string, string>): Promise<void> {
    let raw = "";
    try { raw = await fs.promises.readFile(file, "utf8"); } catch { /* new file */ }
    const lines = raw.split(/\r?\n/);
    const seen = new Set<string>();
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = (lines[i] ?? "").trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const want = updates.get(key);
      if (want === undefined) continue;
      seen.add(key);
      if (trimmed.slice(eq + 1).trim() !== want) {
        lines[i] = `${key}=${want}`;
        changed = true;
      }
    }
    for (const [key, value] of updates) {
      if (seen.has(key)) continue;
      const entry = `${key}=${value}`;
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.splice(lines.length - 1, 0, entry);
      else lines.push(entry);
      changed = true;
    }
    if (changed) await this.atomicWriteText(file, lines.join("\n"));
  }

  /** Writes via a temp file + rename so readers never see a partial file. */
  private async atomicWriteText(file: string, body: string): Promise<void> {
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
    await fs.promises.writeFile(tmp, body, "utf8");
    await fs.promises.rename(tmp, file);
  }

  /** World saves in an instance that can receive a data pack. */
  async listWorlds(instanceId: string): Promise<WorldEntry[]> {
    await this.loadInstance(instanceId);
    const dir = this.savesDir(instanceId);
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { return []; }
    const out: WorldEntry[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const worldDir = path.join(dir, entry.name);
      try {
        const level = fs.statSync(path.join(worldDir, "level.dat"));
        if (!level.isFile()) continue;
        const packsDir = path.join(worldDir, "datapacks");
        let datapackCount = 0;
        try {
          datapackCount = fs.readdirSync(packsDir, { withFileTypes: true })
            .filter((pack) => !pack.name.startsWith(".") &&
              (pack.isDirectory() || pack.name.toLowerCase().endsWith(".zip"))).length;
        } catch { /* no data packs yet */ }
        out.push({
          name: entry.name,
          sizeBytes: directorySize(worldDir),
          lastModified: new Date(level.mtimeMs).toISOString(),
          datapackCount,
        });
      } catch { /* not a world save */ }
    }
    return out.sort((a, b) => collator.compare(b.lastModified, a.lastModified));
  }

  /**
   * Deletes a world save (its folder under saves/) after checking it actually
   * is a world (level.dat present) and that no game process is running for the
   * instance. Mirrors the backup/delete guards so a live world cannot vanish.
   */
  async deleteWorld(instanceId: string, name: string): Promise<void> {
    const world = assertSafeWorldName(name);
    await this.loadInstance(instanceId);
    await this.instances.assertIdle(instanceId);
    const dir = path.join(this.savesDir(instanceId), world);
    const resolved = resolveInside(this.savesDir(instanceId), world);
    if (!fs.existsSync(path.join(resolved, "level.dat"))) {
      throw new ValidationError(`世界存档「${world}」不存在`);
    }
    await fs.promises.rm(dir, { recursive: true, force: true });
  }

  /** Renames a world save folder (saves/<from> -> saves/<to>). */
  async renameWorld(instanceId: string, from: string, to: string): Promise<WorldEntry> {
    const oldName = assertSafeWorldName(from);
    const newName = assertSafeWorldName(to);
    if (oldName === newName) throw new ValidationError("新名称与原名称相同");
    await this.loadInstance(instanceId);
    await this.instances.assertIdle(instanceId);
    const dir = this.savesDir(instanceId);
    const src = resolveInside(dir, oldName);
    const dest = resolveInside(dir, newName);
    if (!fs.existsSync(path.join(src, "level.dat"))) {
      throw new ValidationError(`世界存档「${oldName}」不存在`);
    }
    if (fs.existsSync(dest)) throw new ValidationError(`已存在名为「${newName}」的世界`);
    await fs.promises.rename(src, dest);
    const level = fs.statSync(path.join(dest, "level.dat"));
    let datapackCount = 0;
    try {
      datapackCount = fs.readdirSync(path.join(dest, "datapacks"), { withFileTypes: true })
        .filter((pack) => !pack.name.startsWith(".") &&
          (pack.isDirectory() || pack.name.toLowerCase().endsWith(".zip"))).length;
    } catch { /* no data packs */ }
    return {
      name: newName,
      sizeBytes: directorySize(dest),
      lastModified: new Date(level.mtimeMs).toISOString(),
      datapackCount,
    };
  }

  /** Screenshots saved by the game in <gameDir>/screenshots. */
  async listScreenshots(instanceId: string): Promise<ScreenshotEntry[]> {
    await this.loadInstance(instanceId);
    const dir = path.join(this.gameDir(instanceId), "screenshots");
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch { return []; }
    const out: ScreenshotEntry[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".png")) continue;
      try {
        const stat = fs.statSync(path.join(dir, entry.name));
        out.push({
          name: entry.name,
          sizeBytes: stat.size,
          lastModified: new Date(stat.mtimeMs).toISOString(),
        });
      } catch { /* file vanished mid-listing */ }
    }
    return out.sort((a, b) => collator.compare(b.lastModified, a.lastModified));
  }

  /** Deletes one screenshot after the same name checks used to serve it. */
  async deleteScreenshot(instanceId: string, name: string): Promise<void> {
    const file = await this.screenshotPath(instanceId, name);
    await fs.promises.unlink(file);
  }

  /** Renames one screenshot. The new name must stay inside the screenshots folder. */
  async renameScreenshot(instanceId: string, name: string, nextName: string): Promise<ScreenshotEntry> {
    const file = await this.screenshotPath(instanceId, name);
    const trimmed = nextName.trim();
    const next = trimmed.toLowerCase().endsWith(".png") ? trimmed : `${trimmed}.png`;
    if (next === name) {
      const stat = fs.statSync(file);
      return { name, sizeBytes: stat.size, lastModified: new Date(stat.mtimeMs).toISOString() };
    }
    assertScreenshotName(next);
    const dir = path.join(this.gameDir(instanceId), "screenshots");
    const dest = resolveInside(dir, next);
    if (fs.existsSync(dest)) throw new ValidationError("已有同名截图");
    await fs.promises.rename(file, dest);
    const stat = fs.statSync(dest);
    return { name: next, sizeBytes: stat.size, lastModified: new Date(stat.mtimeMs).toISOString() };
  }

  /** Absolute path of a screenshot after validating it stays inside the folder. */
  async screenshotPath(instanceId: string, name: string): Promise<string> {
    await this.loadInstance(instanceId);
    assertScreenshotName(name);
    const dir = path.join(this.gameDir(instanceId), "screenshots");
    const file = resolveInside(dir, name);
    if (!fs.existsSync(file)) throw new ValidationError("截图不存在");
    return file;
  }

  /**
   * Uploads latest.log to mclo.gs after best-effort token redaction.
   * The returned URL is public for as long as mclo.gs retains the paste.
   */
  async shareLatestLog(instanceId: string): Promise<{ id: string; url: string }> {
    const file = await this.gameLogPath(instanceId, "latest.log");
    const raw = await fs.promises.readFile(file, "utf8");
    const redacted = redactLogText(raw);
    const content = trimLogForShare(redacted);
    if (!content.trim()) throw new ValidationError("latest.log 为空，无法分享");
    const response = await fetch("https://api.mclo.gs/1/log", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "flu-launcher" },
      body: JSON.stringify({
        content,
        source: "flu",
        metadata: [{ key: "launcher", value: "flu", label: "Launcher", visible: true }],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null) as { success?: boolean; id?: string; url?: string; error?: string } | null;
    if (!response.ok || !payload?.success || !payload.id) {
      throw new ValidationError(payload?.error || "日志上传失败，请稍后重试");
    }
    return { id: payload.id, url: payload.url || `https://mclo.gs/${payload.id}` };
  }

  private async installDatapack(
    instanceId: string,
    provider: MarketProviderId,
    project: MarketItemSummary,
    version: MarketVersion,
    rawWorldName?: string,
  ): Promise<MarketInstallResult> {
    if (!rawWorldName) throw new ValidationError("请选择要安装数据包的世界存档");
    const worldName = assertSafeWorldName(rawWorldName);
    const worldDir = path.join(this.savesDir(instanceId), worldName);
    if (!fs.existsSync(path.join(worldDir, "level.dat"))) {
      throw new ValidationError(`World '${worldName}' does not exist in this instance`);
    }
    const packsDir = path.join(worldDir, "datapacks");
    fs.mkdirSync(packsDir, { recursive: true });
    const staging = await fs.promises.mkdtemp(path.join(packsDir, ".market-install-"));
    let destination: string | null = null;
    try {
      const fileName = await this.downloadArchive(instanceId, version, staging, ".zip");
      const target = path.join(packsDir, fileName);
      if (fs.existsSync(target)) throw new ValidationError(`Already installed '${fileName}' in this world`);
      destination = target;
      await fs.promises.rename(path.join(staging, fileName), target);
      await this.db.client.$transaction(async (tx: MarketDbClient) => {
        const versionRow = await this.upsertMarketRecords(provider, project, version, `${worldName}/datapacks/${fileName}`, tx);
        await tx.installedContent.create({
          data: {
            instanceId,
            marketItemId: versionRow.itemId,
            versionId: versionRow.id,
            type: "datapack",
            fileName: `${worldName}/datapacks/${fileName}`,
            enabled: true,
          },
        });
      });
      return {
        instanceId, projectId: project.id, projectName: project.name, type: "datapack",
        kind: "datapack", fileName: `${worldName}/datapacks/${fileName}`,
        versionName: version.versionName, installed: [fileName],
      };
    } catch (err) {
      if (destination) await fs.promises.rm(destination, { force: true }).catch(() => undefined);
      throw err;
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true });
    }
  }

  private async installWorld(
    instanceId: string,
    provider: MarketProviderId,
    project: MarketItemSummary,
    version: MarketVersion,
  ): Promise<MarketInstallResult> {
    const savesDir = this.savesDir(instanceId);
    fs.mkdirSync(savesDir, { recursive: true });
    const stagingRoot = await fs.promises.mkdtemp(path.join(savesDir, ".market-world-"));
    let destination: string | null = null;
    try {
      const archive = await this.downloadArchive(instanceId, version, stagingRoot, ".zip");
      const extractRoot = path.join(stagingRoot, "extract");
      fs.mkdirSync(extractRoot, { recursive: true });
      const root = await this.extractWorld(path.join(stagingRoot, archive), extractRoot);
      const saveName = uniqueWorldName(savesDir, sanitizeWorldName(project.name));
      destination = path.join(savesDir, saveName);
      await fs.promises.rename(root, destination);
      await this.db.client.$transaction(async (tx: MarketDbClient) => {
        const versionRow = await this.upsertMarketRecords(provider, project, version, saveName, tx);
        await tx.installedContent.create({
          data: {
            instanceId,
            marketItemId: versionRow.itemId,
            versionId: versionRow.id,
            type: "world",
            fileName: saveName,
            enabled: true,
          },
        });
      });
      return {
        instanceId, projectId: project.id, projectName: project.name, type: project.type,
        kind: "world", fileName: saveName, versionName: version.versionName, installed: [saveName],
      };
    } catch (err) {
      if (destination) await fs.promises.rm(destination, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    } finally {
      await fs.promises.rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Extracts a world archive and returns the directory that actually contains
   * `level.dat`. Some packs wrap the save in one extra top-level folder; only a
   * single unambiguous wrapper is stripped.
   */
  private async extractWorld(archivePath: string, extractRoot: string): Promise<string> {
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(archivePath);
    const entries = zip.getEntries() as unknown as Array<{ entryName: string; isDirectory: boolean; header: { size: number }; getData(): Buffer }>;
    const normalized = entries.map((entry) => ({ entry, rel: entry.entryName.replace(/\\/g, "/").replace(/^(\.\/)+/, "") }));
    const hasRootLevel = normalized.some(({ rel }) => rel.toLowerCase() === "level.dat");
    let prefix = "";
    if (!hasRootLevel) {
      const firstDirs = new Set(normalized.map(({ rel }) => rel.split("/")[0]).filter(Boolean));
      const candidate = firstDirs.size === 1 ? [...firstDirs][0]! : null;
      if (candidate && normalized.some(({ rel }) => rel.toLowerCase() === `${candidate.toLowerCase()}/level.dat`)) {
        prefix = `${candidate}/`;
      } else {
        throw new ValidationError("World archive does not contain level.dat at its root");
      }
    }
    const budget = new ExtractBudget();
    let root: string | null = null;
    for (const { entry, rel } of normalized) {
      if (!rel || (prefix && !rel.startsWith(prefix))) continue;
      const relative = prefix ? rel.slice(prefix.length) : rel;
      if (!relative) continue;
      const safe = resolveInside(extractRoot, relative);
      budget.reserve(entry);
      if (entry.isDirectory) {
        fs.mkdirSync(safe, { recursive: true });
        continue;
      }
      fs.mkdirSync(path.dirname(safe), { recursive: true });
      const data = entry.getData();
      budget.commit(entry, data.length);
      fs.writeFileSync(safe, data);
      if (relative.toLowerCase() === "level.dat") root = extractRoot;
    }
    if (!root) throw new ValidationError("World archive is empty or invalid");
    return root;
  }

  private savesDir(instanceId: string): string {
    return path.join(this.gameDir(instanceId), "saves");
  }

  private async downloadArchive(
    instanceId: string,
    version: MarketVersion,
    destinationDir: string,
    expectedExt: string,
  ): Promise<string> {
    const expectedName = path.basename(version.fileName.trim() || "download");
    if (expectedName.length > 255 || expectedName.startsWith(".") || expectedName.includes("/") || expectedName.includes("\\")) {
      throw new ValidationError(`Invalid market file name: ${expectedName}`);
    }
    if (!expectedName.toLowerCase().endsWith(expectedExt)) {
      throw new ValidationError(`Market version file '${expectedName}' must be a ${expectedExt} archive`);
    }
    fs.mkdirSync(destinationDir, { recursive: true });
    const dest = path.join(destinationDir, expectedName);
    if (fs.existsSync(dest)) throw new ValidationError(`Already downloaded '${expectedName}'`);
    const { outcome } = this.downloads.enqueue({
      urls: [version.fileUrl],
      dest,
      ...(version.hash ? { checksum: { algorithm: version.hash.algorithm, value: version.hash.value } } : {}),
      ...(version.fileSize > 0 ? { size: version.fileSize } : {}),
      kind: "other",
      provider: version.provider,
      context: { instanceId, market: true },
    });
    const result = await outcome;
    if (result.status !== "completed") {
      throw new DownloadError(`Failed to download '${expectedName}': ${result.snapshot.error ?? "unknown error"}`);
    }
    return expectedName;
  }

  /** Removes the installed file (all installed versions) for a market project from an instance. */
  async uninstallMarket(instanceId: string, provider: MarketProviderId, projectId: string): Promise<string[]> {
    return this.withMarketLock(instanceId, () => this.uninstallMarketUnlocked(instanceId, provider, projectId));
  }

  private async uninstallMarketUnlocked(instanceId: string, provider: MarketProviderId, projectId: string): Promise<string[]> {
    await this.loadInstance(instanceId);
    const item = await this.db.client.marketItem.findUnique({
      where: { provider_externalId: { provider, externalId: projectId } },
    });
    if (!item) return [];
    const rows = await this.db.client.installedContent.findMany({
      where: { instanceId, marketItemId: item.id },
    });
    const removed: string[] = [];
    for (const row of rows) {
      if (row.type === "datapack") {
        const segments = row.fileName.replace(/\\/g, "/").split("/");
        if (segments.length === 3 && segments[1] === "datapacks") {
          const world = assertSafeWorldName(segments[0]!);
          const file = assertSafeFileName(segments[2]!);
          await fs.promises.rm(path.join(this.savesDir(instanceId), world, "datapacks", file), { force: true });
          removed.push(row.fileName);
        }
      } else if (row.type === "world") {
        // A save is player-generated data: uninstalling the market entry must
        // never delete hours of progress. Drop only the tracking row and keep
        // the world in `saves/` (it remains visible in the instance 世界 tab).
        assertSafeWorldName(row.fileName);
      } else {
        const kind = MARKET_TYPE_TO_KIND[row.type as MarketContentType];
        if (kind) {
        const dir = this.contentDir(instanceId, kind);
        const ext = MARKET_KIND_EXTENSIONS[kind];
        const variants = ext
          ? [row.fileName, row.fileName.endsWith(`.${ext}`) ? `${row.fileName}${MOD_DISABLED_SUFFIX}` : row.fileName]
          : [row.fileName];
        for (const v of variants) {
          await fs.promises.rm(path.join(dir, v), { force: true });
        }
        if (ENABLE_SOURCE[kind] === "override") {
          await this.db.client.contentOverride.deleteMany({ where: { instanceId, kind, fileName: row.fileName, worldName: "" } });
        }
          removed.push(row.fileName);
        }
      }
      await this.db.client.installedContent.delete({ where: { id: row.id } });
    }
    if (removed.length > 0) {
      const firstType = rows[0]!.type as MarketContentType;
      this.publishChanged(instanceId, MARKET_TYPE_TO_KIND[firstType] ?? (firstType === "world" ? "world" : "datapack"));
    }
    return removed;
  }

  /** Lists marketplace-sourced content installed in an instance. */
  async listMarket(instanceId: string): Promise<MarketInstalledEntry[]> {
    await this.loadInstance(instanceId);
    const rows = await this.db.client.installedContent.findMany({
      where: { instanceId },
      include: { marketItem: true },
    });
    const out: MarketInstalledEntry[] = [];
    for (const r of rows) {
      let enabled = true;
      if (r.type === "datapack") {
        const segments = r.fileName.replace(/\\/g, "/").split("/");
        if (segments.length !== 3 || segments[1] !== "datapacks") continue;
        try {
          const world = assertSafeWorldName(segments[0]!);
          const file = assertSafeFileName(segments[2]!);
          if (!fs.existsSync(path.join(this.savesDir(instanceId), world, "datapacks", file))) continue;
        } catch { continue; }
      } else if (r.type === "world") {
        try {
          const saveName = assertSafeWorldName(r.fileName);
          if (!fs.existsSync(path.join(this.savesDir(instanceId), saveName, "level.dat"))) continue;
        } catch { continue; }
      } else {
        const kind = MARKET_TYPE_TO_KIND[r.type as MarketContentType];
        if (!kind) continue;
        const entries = await this.list(instanceId, kind);
        const file = entries.find((entry) => entry.fileName === r.fileName);
        if (!file) continue;
        enabled = file.enabled;
      }
      const marketVersion = await this.db.client.marketVersion.findUnique({ where: { id: r.versionId } });
      out.push({
        projectId: r.marketItem.externalId,
        provider: r.marketItem.provider as MarketProviderId,
        name: r.marketItem.name,
        type: r.marketItem.type,
        versionName: marketVersion?.versionName ?? "?",
        fileUrl: marketVersion?.fileUrl ?? "",
        fileName: r.fileName,
        enabled,
        installedAt: r.installedAt.toISOString(),
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Compares installed marketplace files with the newest release that matches
   * the instance's Minecraft version and loader. Network failures for one
   * project are skipped so the rest of the list can still report updates.
   */
  async checkMarketUpdates(instanceId: string): Promise<MarketUpdateEntry[]> {
    const instance = await this.loadInstance(instanceId);
    const rows = await this.db.client.installedContent.findMany({
      where: { instanceId },
      include: { marketItem: true },
    });
    const out: MarketUpdateEntry[] = [];
    for (const row of rows) {
      // Worlds are always saved as a new copy and data packs need a target
      // world, so neither can be replaced in place by an update.
      if (!MARKET_TYPE_TO_KIND[row.type as MarketContentType]) continue;
      try {
        const current = await this.db.client.marketVersion.findUnique({ where: { id: row.versionId } });
        const versions = await this.market.versions(
          row.marketItem.provider as MarketProviderId,
          row.marketItem.externalId,
        );
        // Providers return versions newest-first. Only versions that appear
        // before the installed one can be an upgrade; an installed version
        // that is no longer listed is left untouched instead of downgraded.
        // row.versionId is our own MarketVersion row id, so the provider release
        // is identified by the file it was installed from.
        const installedIndex = versions.findIndex((version) =>
          version.id === row.versionId || (Boolean(current?.fileUrl) && version.fileUrl === current?.fileUrl));
        if (installedIndex <= 0) continue;
        const latest = versions.find((version) => {
          if (versions.indexOf(version) >= installedIndex) return false;
          if (!version.minecraftVersions.includes(instance.minecraftVersion)) return false;
          if (row.type !== "mod") return true;
          const loaders = version.loaders.length > 0
            ? version.loaders
            : version.loader ? [version.loader] : [];
          return loaders.length === 0 || loaders.includes(instance.loader);
        });
        if (!latest) continue;
        out.push({
          projectId: row.marketItem.externalId,
          provider: row.marketItem.provider as MarketProviderId,
          name: row.marketItem.name,
          type: row.marketItem.type,
          fileName: row.fileName,
          versionId: row.versionId,
          currentVersionName: current?.versionName ?? "?",
          latestVersionId: latest.id,
          latestVersionName: latest.versionName,
        });
      } catch (err) {
        this.logger.warn(
          { err, instanceId, projectId: row.marketItem.externalId },
          "market update check failed for project",
        );
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Applies every pending marketplace update for an instance, one project at a
   * time. A failure on one project is recorded and the remaining updates still
   * run, mirroring the per-project error isolation of checkMarketUpdates.
   */
  async applyMarketUpdates(instanceId: string, projectIds?: string[]): Promise<{
    updated: string[];
    failed: Array<{ projectId: string; name: string; error: string }>;
  }> {
    const wanted = projectIds && projectIds.length > 0 ? new Set(projectIds) : null;
    const updates = (await this.checkMarketUpdates(instanceId)).filter((update) => !wanted || wanted.has(update.projectId));
    const updated: string[] = [];
    const failed: Array<{ projectId: string; name: string; error: string }> = [];
    for (const update of updates) {
      try {
        await this.installMarket(instanceId, update.provider, update.projectId, update.latestVersionId);
        updated.push(update.projectId);
      } catch (err) {
        failed.push({
          projectId: update.projectId,
          name: update.name,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { updated, failed };
  }

  private async downloadMarketFile(
    instanceId: string,
    kind: ContentKind,
    version: MarketVersion,
    stagingDir?: string,
  ): Promise<string> {
    const expectedName = path.basename(version.fileName.trim() || "download");
    if (expectedName.length > 255 || expectedName.startsWith(".") || expectedName.includes("/") || expectedName.includes("\\")) {
      throw new ValidationError(`Invalid market file name: ${expectedName}`);
    }
    const ext = MARKET_KIND_EXTENSIONS[kind];
    if (ext && !expectedName.toLowerCase().endsWith(`.${ext}`)) {
      throw new ValidationError(`Market version file '${expectedName}' does not match kind '${kind}'`);
    }

    const dir = stagingDir ?? this.contentDir(instanceId, kind);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, expectedName);
    if (fs.existsSync(dest)) {
      throw new ValidationError(`Already installed '${expectedName}' in this instance`);
    }

    const { outcome } = this.downloads.enqueue({
      urls: [version.fileUrl],
      dest,
      ...(version.hash ? { checksum: { algorithm: version.hash.algorithm, value: version.hash.value } } : {}),
      ...(version.fileSize > 0 ? { size: version.fileSize } : {}),
      kind: "other",
      provider: version.provider,
      context: { instanceId, market: true },
    });
    const result = await outcome;
    if (result.status !== "completed") {
      throw new DownloadError(
        `Failed to download '${expectedName}': ${result.snapshot.error ?? "unknown error"}`,
      );
    }
    return expectedName;
  }

  private async upsertMarketRecords(
    provider: MarketProviderId,
    project: MarketItemSummary,
    version: MarketVersion,
    fileName: string,
    client: MarketDbClient = this.db.client,
  ): Promise<{ itemId: string; id: string }> {
    const item = await client.marketItem.upsert({
      where: { provider_externalId: { provider, externalId: project.id } },
      update: { name: project.name, type: project.type, slug: project.slug, description: project.description, author: project.author, iconUrl: project.iconUrl, website: project.website, downloads: project.downloads },
      create: {
        provider,
        externalId: project.id,
        name: project.name,
        type: project.type,
        slug: project.slug,
        description: project.description,
        author: project.author,
        iconUrl: project.iconUrl,
        website: project.website,
        downloads: project.downloads,
      },
    });

    const baseVersionData = {
      itemId: item.id,
      versionName: version.versionName,
      minecraftVersions: version.minecraftVersions.join(","),
      loader: version.loader,
      fileUrl: version.fileUrl,
      fileName: fileName,
      fileSize: version.fileSize,
      hashAlgorithm: version.hash?.algorithm ?? null,
      hashValue: version.hash?.value ?? null,
      releaseDate: version.releaseDate ? new Date(version.releaseDate) : null,
    };
    const versionData =
      version.dependencies.length > 0
        ? { ...baseVersionData, dependencies: JSON.stringify(version.dependencies) }
        : baseVersionData;
    let versionRow = await client.marketVersion.findFirst({
      where: { itemId: item.id, fileUrl: version.fileUrl },
    });
    if (!versionRow) {
      versionRow = await client.marketVersion.create({ data: versionData });
    } else {
      versionRow = await client.marketVersion.update({ where: { id: versionRow.id }, data: versionData });
    }

    await client.contentDependency.deleteMany({ where: { parentVersionId: versionRow.id } });
    for (const dep of version.dependencies) {
      if (!dep.dependencyId) continue;
      await client.contentDependency.create({
        data: {
          parentVersionId: versionRow.id,
          dependencyId: dep.dependencyId,
          required: dep.type === "required",
        },
      });
    }
    return { itemId: item.id, id: versionRow.id };
  }

  private skeleton(
    instanceId: string,
    provider: MarketProviderId,
    projectId: string,
    versionId: string,
  ): MarketInstallResult {
    return { instanceId, projectId, projectName: projectId, type: "mod", kind: "mod", fileName: "", versionName: versionId, installed: [] };
  }

  // ------------------------------------------------------------------ helpers

  private listRenameBased(kind: ContentKind, dir: string): ContentEntry[] {
    const suffix = `.${this.jarExtension(kind)}`;
    const disabledSuffix = suffix + MOD_DISABLED_SUFFIX;
    const byBase = new Map<string, ContentEntry>();
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return [];
    }
    for (const name of entries) {
      const isActive = name.endsWith(suffix);
      if (!isActive && !name.endsWith(disabledSuffix)) continue;
      const base = isActive ? name : name.slice(0, -MOD_DISABLED_SUFFIX.length);
      if (!isActive && byBase.has(base)) continue;
      let size = 0;
      let mtimeMs = 0;
      try {
        const st = fs.statSync(path.join(dir, name));
        size = st.size;
        mtimeMs = st.mtimeMs;
      } catch {
        /* ignore unreadable */
      }
      byBase.set(base, { fileName: base, size, mtimeMs, enabled: isActive });
    }
    return [...byBase.values()].sort(byFileName);
  }

  private async listOverrideBased(
    instanceId: string,
    kind: ContentKind,
    dir: string,
  ): Promise<ContentEntry[]> {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    if (entries.length === 0) return [];
    const overrides: Array<{ fileName: string; enabled: boolean }> = await this.db.client.contentOverride.findMany({
      where: { instanceId, kind, worldName: "" },
      select: { fileName: true, enabled: true },
    });
    const enabledMap = new Map<string, boolean>(overrides.map((o) => [o.fileName, o.enabled]));

    const out: ContentEntry[] = [];
    for (const e of entries) {
      const stat = e.isDirectory()
        ? this.safeStatDir(dir, e.name)
        : this.safeStatFile(dir, e.name);
      if (stat === null) continue;
      out.push({
        fileName: e.name,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        enabled: enabledMap.get(e.name) ?? true,
      });
    }
    return out.sort(byFileName);
  }

  private toggleRename(kind: ContentKind, dir: string, fileName: string, enabled: boolean): void {
    const activeName = toActiveName(fileName, this.jarExtension(kind));
    const activePath = path.join(dir, activeName);
    const disabledPath = path.join(dir, activeName + MOD_DISABLED_SUFFIX);

    const target = enabled ? activePath : disabledPath;
    const current = enabled ? disabledPath : activePath;
    if (fs.existsSync(target)) return; // already in the requested state
    if (!fs.existsSync(current)) {
      throw new ValidationError(`Content file not found: ${fileName}`);
    }
    fs.renameSync(current, target);
  }

  private jarExtension(kind: ContentKind): string {
    return kind === "mod" ? "jar" : "zip";
  }

  private assertExtension(kind: ContentKind, fileName: string): void {
    const expected = this.jarExtension(kind);
    if (!fileName.toLowerCase().endsWith(`.${expected}`)) {
      throw new ValidationError(
        `Content kind '${kind}' only accepts '.${expected}' files (got '${fileName}')`,
      );
    }
  }

  private async upsertOverride(
    instanceId: string,
    kind: ContentKind,
    fileName: string,
    enabled: boolean,
  ): Promise<void> {
    const def = { instanceId, kind, fileName, worldName: "" };
    const existing = await this.db.client.contentOverride.findFirst({ where: def });
    if (existing) {
      await this.db.client.contentOverride.update({
        where: { id: existing.id },
        data: { enabled },
      });
    } else {
      await this.db.client.contentOverride.create({ data: { ...def, enabled } });
    }
  }

  private safeStatFile(dir: string, name: string): { size: number; mtimeMs: number } | null {
    try {
      const st = fs.statSync(path.join(dir, name));
      return st.isFile() ? { size: st.size, mtimeMs: st.mtimeMs } : null;
    } catch {
      return null;
    }
  }

  private safeStatDir(dir: string, name: string): { size: number; mtimeMs: number } | null {
    try {
      const st = fs.statSync(path.join(dir, name));
      return st.isDirectory() ? { size: 0, mtimeMs: st.mtimeMs } : null;
    } catch {
      return null;
    }
  }

  private publishChanged(instanceId: string, kind: ContentKind | "datapack" | "world"): void {
    this.bus.publish(Events.CONTENT_CHANGED, { kind }, instanceId);
  }
}

function directorySize(dir: string, depth = 0): number {
  if (depth > 16) return 0;
  let total = 0;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch { return 0; }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) total += directorySize(target, depth + 1);
    else {
      try { total += fs.statSync(target).size; } catch { /* ignore */ }
    }
  }
  return total;
}

function sanitizeWorldName(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80);
  return cleaned || "Market World";
}

function uniqueWorldName(savesDir: string, base: string): string {
  let name = base;
  for (let i = 2; fs.existsSync(path.join(savesDir, name)); i += 1) name = `${base} (${i})`;
  return name;
}

function assertScreenshotName(name: string): void {
  if (
    !name
    || name.length > 132
    || !/\.png$/i.test(name)
    || name === ".png"
    || /[\\/]/.test(name)
    || name.includes("..")
    || /[\x00-\x1f]/.test(name)
  ) {
    throw new ValidationError("截图文件名无效");
  }
}

function redactLogText(text: string): string {
  return text.split(/\r?\n/).map((line) => redactProcessLine(line, [])).join("\n");
}

function trimLogForShare(text: string): string {
  const lines = text.split(/\r?\n/);
  const limited = lines.length > 25_000 ? lines.slice(-25_000) : lines;
  let out = limited.join("\n");
  const maxBytes = 8 * 1024 * 1024;
  if (Buffer.byteLength(out, "utf8") <= maxBytes) return out;
  const notice = "\n\n[flu: 日志过长，已保留末尾部分]\n\n";
  while (Buffer.byteLength(out, "utf8") > maxBytes - Buffer.byteLength(notice, "utf8") && out.length > 1024) {
    out = out.slice(Math.ceil(out.length / 8));
  }
  return notice + out;
}

function assertSafeWorldName(name: string): string {
  if (!name || name.length > 200 || name === "." || name === ".." ||
      name.includes("/") || name.includes("\\") || name.startsWith(".")) {
    throw new ValidationError("Invalid world name");
  }
  return name;
}

/**
 * Normalizes any accepted mod reference to its active file name (`foo.jar`):
 *   - strips a trailing `.disabled` suffix,
 *   - guarantees the matching content extension is present.
 */
function toActiveName(fileName: string, ext: string): string {
  let base = fileName;
  if (base.endsWith(MOD_DISABLED_SUFFIX)) base = base.slice(0, -MOD_DISABLED_SUFFIX.length);
  return base.endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

/**
 * Guards against path-traversal / absolute-path file names coming from the API.
 * Also forbids hidden dot-files that belong to the OS/tooling.
 */
function assertSafeFileName(fileName: string): string {
  if (fileName.length === 0 || fileName.length > 255) {
    throw new ValidationError("Invalid content file name");
  }
  if (fileName === "." || fileName === ".." || fileName.includes("/") || fileName.includes("\\")) {
    throw new ValidationError("Content file name must be a bare file name");
  }
  if (fileName.startsWith(".")) {
    throw new ValidationError("Content file name must not start with '.'");
  }
  return fileName;
}
