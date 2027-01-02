import crypto from "node:crypto";
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import type { AppContainer } from "../../container.js";
import { ValidationError } from "../../errors/index.js";
import { pingServer } from "../servers/server-ping.js";
import { getDownloadSpeedLimitBps, setDownloadSpeedLimitBps } from "../download/download-throttle.js";
import { loadJavaNews } from "../news/news-service.js";
import { applyProxy, normalizeProxyUrl } from "../../infrastructure/http/proxy.js";
import { effectiveGameDir, isExcludedPath, isStrictlyInside, nestedLauncherDirs } from "../../utils/game-dir.js";
import { BackupScheduler } from "./backup-scheduler.js";
import { migrateLegacyContent } from "../../instance/content-migration.js";
import {
  defaultToolkitState,
  loadToolkitState,
  saveToolkitState,
  type ToolkitServer,
  type ToolkitState,
} from "./toolkit-state.js";

const execFileAsync = promisify(execFile);

export interface ToolkitResult {
  action: string;
  ok: boolean;
  message: string;
  data?: unknown;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const DIR_WALK_CONCURRENCY = 16;

async function dirSize(root: string): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  const dirs: string[] = [root];
  const paths: string[] = [];
  let busy = 0;
  await new Promise<void>((resolve) => {
    const pump = (): void => {
      while (busy < DIR_WALK_CONCURRENCY && (paths.length > 0 || dirs.length > 0)) {
        busy += 1;
        const file = paths.pop();
        const job = file !== undefined
          ? fs.promises.stat(file).then((stat) => { bytes += stat.size; files += 1; }, () => undefined)
          : readDir(dirs.pop()!);
        void job.then(() => { busy -= 1; pump(); });
      }
      if (busy === 0) resolve();
    };
    const readDir = async (dir: string): Promise<void> => {
      let entries: fs.Dirent[];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) dirs.push(path.join(dir, entry.name));
        else if (entry.isFile()) paths.push(path.join(dir, entry.name));
      }
    };
    pump();
  });
  return { bytes, files };
}

function redactPaths(text: string): string {
  return text
    .replace(/[A-Za-z]:\\[^\s"']+/g, "[PATH]")
    .replace(/\/(?:Users|home|opt|usr)\/[^\s"']+/g, "[PATH]")
    .replace(/(--(?:accessToken|clientToken|authSession)(?:=|\s+))[^\s]+/gi, "$1[REDACTED]");
}

function chineseNewsSummary(title: string, excerpt: string, kindLabel: string): string {
  const glossary: Array<[RegExp, string]> = [
    [/bug fixes?/gi, "问题修复"],
    [/crash(es|ed)?/gi, "崩溃"],
    [/performance/gi, "性能"],
    [/security/gi, "安全"],
    [/multiplayer/gi, "多人游戏"],
    [/snapshot/gi, "快照"],
    [/release/gi, "正式版"],
  ];
  let text = excerpt || title;
  for (const [pattern, replacement] of glossary) text = text.replace(pattern, replacement);
  return `${kindLabel}「${title}」：${text.slice(0, 180)}`;
}

export class ToolkitService {
  private state: ToolkitState;
  private readonly scheduler: BackupScheduler;

  constructor(private readonly c: AppContainer) {
    this.state = loadToolkitState(c.config.dataDir);
    setDownloadSpeedLimitBps(this.state.speedLimitKBps * 1024);
    this.restoreProxy();
    this.scheduler = new BackupScheduler({
      schedule: () => ({ hours: this.state.scheduledBackupHours, since: this.state.scheduledBackupSince }),
      listInstances: () => c.instances.list(),
      assertIdle: (id) => c.instances.assertIdle(id),
      listBackups: (id) => c.backups.list(id),
      createBackup: (id, opts) => c.backups.create(id, opts),
      logger: c.logger,
    });
  }

  private restoreProxy(): void {
    if (!this.state.httpProxy) return;
    try {
      applyProxy(this.state.httpProxy);
    } catch (err) {
      this.c.logger.warn({ err: err instanceof Error ? err.message : String(err) }, "ignoring invalid saved proxy");
    }
  }

  /** Starts background work; called once the database is ready. */
  async startBackground(): Promise<void> {
    if (!this.state.httpProxy) {
      try {
        const saved = (await this.c.settings.getAll()).httpProxy;
        if (saved) {
          applyProxy(saved);
          this.state.httpProxy = saved;
          this.persist();
        }
      } catch (err) {
        this.c.logger.warn({ err }, "failed to restore proxy from settings");
      }
    }
    if (this.state.scheduledBackupHours > 0 && !this.state.scheduledBackupSince) {
      this.state.scheduledBackupSince = Date.now();
      this.persist();
    }
    try {
      await migrateLegacyContent(this.c.config, this.c.db.client, this.c.logger);
    } catch (err) {
      this.c.logger.warn({ err }, "content migration skipped");
    }
    this.scheduler.start();
  }

  stopBackground(): void {
    this.scheduler.stop();
  }

  snapshot(): ToolkitState {
    return this.state;
  }

  private persist(): void {
    saveToolkitState(this.c.config.dataDir, this.state);
  }

  private currentInstanceId(params: Record<string, unknown>): string {
    const id = asString(params.instanceId);
    if (!id) throw new ValidationError("需要先选择一个实例");
    return id;
  }

  async overview(): Promise<Record<string, unknown>> {
    const [instances, playtime] = await Promise.all([this.c.instances.list(), this.c.launch.playtimeStats()]);
    const downloads = this.c.downloads.stats();
    const diskScan = dirSize(this.c.config.dataDir);
    const health = { healthy: 0, issues: 0, notInstalled: 0 };
    for (const instance of instances.slice(0, 24)) {
      try {
        const report = await this.c.health.check(instance.id);
        if (report.overall === "healthy") health.healthy += 1;
        else if (report.overall === "not_installed") health.notInstalled += 1;
        else health.issues += 1;
      } catch {
        health.issues += 1;
      }
    }
    const disk = await diskScan;
    return {
      instanceCount: instances.length,
      favoriteCount: instances.filter((item) => item.favorite).length,
      playtimeSeconds: playtime.totalSeconds,
      downloadSpeedBps: downloads.aggregateSpeedBps,
      queuedDownloads: downloads.queued,
      activeDownloads: downloads.active,
      diskBytes: disk.bytes,
      diskFiles: disk.files,
      health,
      liveSessions: this.c.launch.listSessions().length,
      speedLimitKBps: this.state.speedLimitKBps,
    };
  }

  async run(action: string, params: Record<string, unknown> = {}): Promise<ToolkitResult> {
    const data = await this.dispatch(action, params);
    const message = typeof data === "object" && data && "message" in data && typeof (data as { message: unknown }).message === "string"
      ? (data as { message: string }).message
      : "已完成";
    return { action, ok: true, message, data };
  }

  private async dispatch(action: string, params: Record<string, unknown>): Promise<unknown> {
    switch (action) {
      case "overview":
        return { message: "总览已刷新", ...(await this.overview()) };
      case "playtimeDaily":
        return this.playtimeDaily();
      case "downloadTrend":
        return this.downloadTrend();
      case "healthDistribution":
        return (await this.overview()).health;
      case "diskUsage":
        return this.diskUsage();
      case "prefs.get":
        return this.state;
      case "prefs.set":
        return this.setPrefs(params);
      case "search":
        return this.globalSearch(asString(params.query));
      case "worlds.list":
        return this.c.content.listWorlds(this.currentInstanceId(params));
      case "worlds.sizes":
        return this.worldSizes(this.currentInstanceId(params));
      case "screenshots.list":
        return this.listScreenshots(this.currentInstanceId(params), asString(params.date));
      case "mods.list":
        return this.c.content.list(this.currentInstanceId(params), "mod");
      case "mods.deps":
        return this.checkModDeps(this.currentInstanceId(params));
      case "mods.conflicts":
        return this.checkModConflicts(this.currentInstanceId(params));
      case "resourcepacks.list":
        return this.listPackOrder(this.currentInstanceId(params));
      case "resourcepacks.reorder":
        return this.reorderPacks(this.currentInstanceId(params), params.order);
      case "configs.list":
        return this.listConfigs(this.currentInstanceId(params));
      case "configs.read":
        return this.readConfig(this.currentInstanceId(params), asString(params.file));
      case "configs.write":
        return this.writeConfig(this.currentInstanceId(params), asString(params.file), asString(params.content));
      case "logs.search":
        return this.searchLogs(this.currentInstanceId(params), asString(params.query), asString(params.level));
      case "logs.redact":
        return this.redactLatestLog(this.currentInstanceId(params));
      case "logs.errors":
        return this.countLogErrors(this.currentInstanceId(params));
      case "diagnostics.export":
        return this.exportDiagnostics(asString(params.instanceId) || undefined);
      case "servers.list":
        return this.state.servers;
      case "servers.save":
        return this.saveServer(params);
      case "servers.import":
        return this.importServers(asString(params.text), asString(params.path));
      case "servers.export":
        return { message: "服务器列表已导出", text: this.exportServers() };
      case "servers.pingAll":
        return this.pingAllServers();
      case "servers.lan":
        return this.discoverLan();
      case "servers.srv":
        return this.lookupSrv(asString(params.host));
      case "java.details":
        return this.javaDetails();
      case "java.markUnavailable":
        return this.markJava(asString(params.path), params.unavailable !== false);
      case "downloads.retryFailed":
        return this.retryFailedDownloads();
      case "downloads.setPriority":
        return this.setDownloadPriority(asString(params.taskId), asNumber(params.priority, 10));
      case "downloads.clearTemp":
        return this.clearTempDownloads();
      case "downloads.pauseAll":
        return this.controlAllDownloads("pause");
      case "downloads.resumeAll":
        return this.controlAllDownloads("resume");
      case "downloads.cancelAll":
        return this.controlAllDownloads("cancel");
      case "downloads.speedLimit":
        return this.setSpeedLimit(asNumber(params.kBps, 0));
      case "backup.retention":
        return this.setBackupRetention(asNumber(params.count, 8));
      case "backup.worldsOnly":
        return this.backupWorldsOnly(this.currentInstanceId(params));
      case "backup.schedule":
        return this.setBackupSchedule(asNumber(params.hours, 0));
      case "backup.prune":
        return this.pruneBackups(this.currentInstanceId(params));
      case "cache.cleanLibraries":
        return this.cleanDir(path.join(this.c.config.dataDir, "libraries"), "共享库缓存");
      case "cache.cleanOldVersions":
        return this.cleanOldVersions();
      case "data.info":
        return this.dataInfo();
      case "data.migrate":
        return this.migrateData(asString(params.target));
      case "proxy.set":
        return this.setProxy(asString(params.url) || null);
      case "proxy.detect":
        return this.detectProxy();
      case "instances.groups":
        return this.state.groups;
      case "instances.saveGroup":
        return this.saveGroup(params);
      case "instances.pin":
        return this.pinInstance(asString(params.instanceId), params.pinned !== false);
      case "instances.batchMemory":
        return this.batchMemory(asNumber(params.memoryMaxMb, 4096), Array.isArray(params.ids) ? params.ids.map(String) : undefined);
      case "instances.importLegacy":
        return this.scanLegacyLaunchers();
      case "instances.disk":
        return this.instanceDisk(this.currentInstanceId(params));
      case "instances.exportList":
        return this.exportInstanceList();
      case "instances.favorite":
        return this.toggleFavorite(this.currentInstanceId(params));
      case "instances.note":
        return this.setNote(this.currentInstanceId(params), asString(params.note));
      case "instances.tag":
        return this.addTag(this.currentInstanceId(params), asString(params.tag));
      case "market.recommend":
        return this.recommendContent(this.currentInstanceId(params));
      case "market.previewPack":
        return this.previewPack(asString(params.path));
      case "market.comparePacks":
        return this.comparePacks(asString(params.left), asString(params.right));
      case "accounts.skins":
        return this.accountSkins(asString(params.accountId));
      case "news.cached":
        return this.cachedNews();
      case "news.summary":
        return this.newsSummary();
      case "hash.file":
        return this.hashFile(asString(params.path), asString(params.algorithm) || "sha1");
      case "uuid.offline":
        return this.offlineUuid(asString(params.name) || "Player");
      case "launch.profile":
        return this.launchProfile(this.currentInstanceId(params), asString(params.accountId));
      case "launch.stopAll":
        return this.stopAll();
      case "system.memory":
        return { message: "已读取系统信息", ...(await this.systemInfo()) };
      case "feature.used":
        return this.markUsed(asString(params.id));
      default:
        throw new ValidationError(`未知工具动作：${action}`);
    }
  }

  private async playtimeDaily(): Promise<unknown> {
    const rows = await this.c.db.client.launchSession.findMany({
      select: { startedAt: true, endedAt: true, status: true },
    });
    const days: Array<{ date: string; seconds: number }> = [];
    const now = new Date();
    for (let i = 29; i >= 0; i--) {
      const day = new Date(now);
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - i);
      const next = new Date(day);
      next.setDate(next.getDate() + 1);
      let seconds = 0;
      for (const row of rows) {
        const start = row.startedAt.getTime();
        if (start < day.getTime() || start >= next.getTime()) continue;
        const end = row.endedAt ?? (row.status === "running" ? now : row.startedAt);
        seconds += Math.max(0, Math.floor((end.getTime() - start) / 1000));
      }
      days.push({ date: day.toISOString().slice(0, 10), seconds });
    }
    return { message: "已统计近 30 日游玩时长", days };
  }

  private downloadTrend(): unknown {
    const tasks = this.c.downloads.listTasks();
    const buckets = new Map<string, number>();
    for (const task of tasks) {
      const key = task.status;
      buckets.set(key, (buckets.get(key) ?? 0) + (task.receivedBytes || 0));
    }
    return {
      message: "已汇总下载吞吐",
      speedBps: this.c.downloads.stats().aggregateSpeedBps,
      byStatus: Object.fromEntries(buckets),
      limitBps: getDownloadSpeedLimitBps(),
    };
  }

  private async diskUsage(): Promise<unknown> {
    const { dataDir, instancesDir, cacheDir } = this.c.config;
    const [data, instances, cache] = await Promise.all([dirSize(dataDir), dirSize(instancesDir), dirSize(cacheDir)]);
    return { message: "已统计磁盘占用", data, instances, cache };
  }

  private setPrefs(params: Record<string, unknown>): unknown {
    if (typeof params.allowMultiInstance === "boolean") this.state.allowMultiInstance = params.allowMultiInstance;
    if (typeof params.autoOpenCrash === "boolean") this.state.autoOpenCrash = params.autoOpenCrash;
    if (typeof params.confirmLaunch === "boolean") this.state.confirmLaunch = params.confirmLaunch;
    if (typeof params.skipAssetCheck === "boolean") this.state.skipAssetCheck = params.skipAssetCheck;
    if (typeof params.closeToTray === "boolean") this.state.closeToTray = params.closeToTray;
    if (typeof params.keepTrayOnBoot === "boolean") this.state.keepTrayOnBoot = params.keepTrayOnBoot;
    if (params.exitAction === "keep" || params.exitAction === "minimize" || params.exitAction === "tray" || params.exitAction === "close") {
      this.state.exitAction = params.exitAction;
    }
    if (typeof params.lastWorld === "string" && typeof params.instanceId === "string") {
      this.state.lastWorld[params.instanceId] = params.lastWorld;
    }
    if (typeof params.lastServer === "string" && typeof params.instanceId === "string") {
      this.state.lastServer[params.instanceId] = params.lastServer;
    }
    this.persist();
    return { message: "偏好已保存", state: this.state };
  }

  private async globalSearch(query: string): Promise<unknown> {
    const q = query.toLowerCase();
    const instances = (await this.c.instances.list())
      .filter((item) => !q || item.name.toLowerCase().includes(q) || item.minecraftVersion.includes(q) || item.loader.includes(q))
      .slice(0, 12)
      .map((item) => ({ id: item.id, name: item.name, version: item.minecraftVersion, loader: item.loader }));
    let market: Array<{ id: string; name: string }> = [];
    if (q.length >= 2) {
      try {
        const result = await this.c.market.search("modrinth", { query, limit: 8 });
        market = result.items.map((item) => ({ id: item.id, name: item.name }));
      } catch {
        market = [];
      }
    }
    return { message: `找到 ${instances.length} 个实例、${market.length} 条内容`, instances, market };
  }

  private async worldSizes(instanceId: string): Promise<unknown> {
    const worlds = await this.c.content.listWorlds(instanceId);
    const total = worlds.reduce((sum, world) => sum + world.sizeBytes, 0);
    return { message: `共 ${worlds.length} 个世界，占用 ${total} 字节`, worlds, total };
  }

  private async listScreenshots(instanceId: string, date: string): Promise<unknown> {
    const dir = path.join(this.c.instances.gameDirectoryOf(await this.c.instances.require(instanceId)), "screenshots");
    let names: string[] = [];
    try {
      names = (await fs.promises.readdir(dir)).filter((name) => /\.(png|jpg|jpeg|webp)$/i.test(name));
    } catch {
      names = [];
    }
    const items = [];
    for (const name of names) {
      const stat = await fs.promises.stat(path.join(dir, name));
      const day = new Date(stat.mtimeMs).toISOString().slice(0, 10);
      if (date && day !== date) continue;
      items.push({ name, sizeBytes: stat.size, date: day, lastModified: new Date(stat.mtimeMs).toISOString() });
    }
    return { message: `找到 ${items.length} 张截图`, items };
  }

  private async checkModDeps(instanceId: string): Promise<unknown> {
    const mods = await this.c.content.list(instanceId, "mod");
    const names = mods.map((mod) => mod.fileName.toLowerCase());
    const missing: string[] = [];
    if (names.some((name) => name.includes("sodium")) && !names.some((name) => name.includes("fabric-api") || name.includes("fabric_api"))) {
      const instance = await this.c.instances.get(instanceId);
      if (instance.loader === "fabric") missing.push("Sodium 通常需要 Fabric API");
    }
    if (names.some((name) => name.includes("iris")) && !names.some((name) => name.includes("sodium"))) {
      missing.push("Iris 需要 Sodium");
    }
    return { message: missing.length ? missing.join("；") : "未发现明显缺失依赖", missing, mods: mods.length };
  }

  private async checkModConflicts(instanceId: string): Promise<unknown> {
    const mods = await this.c.content.list(instanceId, "mod");
    const enabled = mods.filter((mod) => mod.enabled).map((mod) => mod.fileName.toLowerCase());
    const conflicts: string[] = [];
    if (enabled.some((name) => name.includes("optifine")) && enabled.some((name) => name.includes("sodium"))) {
      conflicts.push("OptiFine 与 Sodium 不能同时启用");
    }
    if (enabled.some((name) => name.includes("optifine")) && enabled.some((name) => name.includes("iris"))) {
      conflicts.push("OptiFine 与 Iris 不能同时启用");
    }
    const bases = new Map<string, number>();
    for (const name of enabled) {
      const base = name.replace(/[-_]?\d[\w.-]*\.jar$/, "").replace(/\.jar$/, "");
      bases.set(base, (bases.get(base) ?? 0) + 1);
    }
    for (const [base, count] of bases) {
      if (count > 1) conflicts.push(`可能重复安装：${base}`);
    }
    return { message: conflicts.length ? conflicts.join("；") : "未发现明显冲突", conflicts };
  }

  private async listPackOrder(instanceId: string): Promise<unknown> {
    const packs = await this.c.content.list(instanceId, "resourcepack");
    const optionsPath = path.join(this.c.instances.gameDirectoryOf(await this.c.instances.require(instanceId)), "options.txt");
    let order: string[] = packs.map((pack) => pack.fileName);
    try {
      const text = await fs.promises.readFile(optionsPath, "utf8");
      const line = text.split(/\r?\n/).find((item) => item.startsWith("resourcePacks:"));
      if (line) {
        const parsed = JSON.parse(line.slice("resourcePacks:".length)) as unknown;
        if (Array.isArray(parsed)) order = parsed.map(String);
      }
    } catch {
      /* keep folder order */
    }
    return { message: `当前有 ${packs.length} 个资源包`, packs, order };
  }

  private async reorderPacks(instanceId: string, orderRaw: unknown): Promise<unknown> {
    const order = Array.isArray(orderRaw) ? orderRaw.map(String) : [];
    if (order.length === 0) throw new ValidationError("需要提供资源包顺序");
    const optionsPath = path.join(this.c.instances.gameDirectoryOf(await this.c.instances.require(instanceId)), "options.txt");
    let text = "";
    try {
      text = await fs.promises.readFile(optionsPath, "utf8");
    } catch {
      text = "";
    }
    const line = `resourcePacks:${JSON.stringify(order)}`;
    const next = text.includes("resourcePacks:")
      ? text.replace(/^resourcePacks:.*$/m, line)
      : `${text.trim()}\n${line}\n`;
    await fs.promises.writeFile(optionsPath, next, "utf8");
    return { message: "资源包顺序已写入 options.txt", order };
  }

  private async listConfigs(instanceId: string): Promise<unknown> {
    const dir = path.join(this.c.instances.gameDirectoryOf(await this.c.instances.require(instanceId)), "config");
    const files: Array<{ name: string; size: number }> = [];
    const walk = async (current: string, prefix: string): Promise<void> => {
      let entries: fs.Dirent[] = [];
      try {
        entries = await fs.promises.readdir(current, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walk(path.join(current, entry.name), rel);
          continue;
        }
        if (!/\.(toml|json|cfg|txt|properties|yml|yaml|conf)$/i.test(entry.name)) continue;
        const stat = await fs.promises.stat(path.join(current, entry.name));
        if (stat.size > 512_000) continue;
        files.push({ name: rel, size: stat.size });
      }
    };
    await walk(dir, "");
    return { message: `找到 ${files.length} 个配置文件`, files: files.slice(0, 200) };
  }

  private async configPath(instanceId: string, file: string): Promise<string> {
    if (!file || file.includes("..") || path.isAbsolute(file)) throw new ValidationError("配置文件路径无效");
    return path.join(effectiveGameDir(this.c.instances, instanceId, await this.c.instances.require(instanceId)), "config", file);
  }

  private async readConfig(instanceId: string, file: string): Promise<unknown> {
    await this.c.instances.require(instanceId);
    const full = await this.configPath(instanceId, file);
    const content = await fs.promises.readFile(full, "utf8");
    return { message: `已读取 ${file}`, file, content };
  }

  private async writeConfig(instanceId: string, file: string, content: string): Promise<unknown> {
    await this.c.instances.require(instanceId);
    const full = await this.configPath(instanceId, file);
    await fs.promises.mkdir(path.dirname(full), { recursive: true });
    await fs.promises.writeFile(full, content, "utf8");
    return { message: `已保存 ${file}`, file };
  }

  private async readLatestLog(instanceId: string): Promise<string> {
    const file = path.join(this.c.instances.gameDirectoryOf(await this.c.instances.require(instanceId)), "logs", "latest.log");
    try {
      return await fs.promises.readFile(file, "utf8");
    } catch {
      return "";
    }
  }

  private async searchLogs(instanceId: string, query: string, level: string): Promise<unknown> {
    const text = await this.readLatestLog(instanceId);
    const lines = text.split(/\r?\n/).filter((line) => {
      if (query && !line.toLowerCase().includes(query.toLowerCase())) return false;
      if (level && !line.toUpperCase().includes(level.toUpperCase())) return false;
      return true;
    });
    return { message: `匹配 ${lines.length} 行`, lines: lines.slice(0, 200) };
  }

  private async redactLatestLog(instanceId: string): Promise<unknown> {
    const text = redactPaths(await this.readLatestLog(instanceId));
    return { message: "日志已脱敏", text };
  }

  private async countLogErrors(instanceId: string): Promise<unknown> {
    const text = await this.readLatestLog(instanceId);
    const lines = text.split(/\r?\n/);
    const errors = lines.filter((line) => /\b(ERROR|FATAL|Exception)\b/.test(line)).length;
    const oom = lines.filter((line) => /OutOfMemoryError/i.test(line)).length;
    const missing = lines.filter((line) => /Missing|NoClassDefFoundError|ModResolutionException/i.test(line)).length;
    return { message: `错误 ${errors} 行，内存溢出 ${oom}，缺模组迹象 ${missing}`, errors, oom, missing };
  }

  private async exportDiagnostics(instanceId?: string): Promise<unknown> {
    const dir = path.join(this.c.config.dataDir, "diagnostics");
    await fs.promises.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(dir, `flu-diagnostics-${stamp}.txt`);
    const instances = await this.c.instances.list();
    const java = await this.c.java.list();
    const parts = [
      `flu diagnostics ${stamp}`,
      `node ${process.version}`,
      `platform ${process.platform} ${os.release()}`,
      `instances ${instances.length}`,
      `java ${java.map((item) => `${item.majorVersion}:${item.path}`).join(" | ")}`,
      `downloads ${JSON.stringify(this.c.downloads.stats())}`,
    ];
    if (instanceId) {
      parts.push("--- latest.log ---");
      parts.push(redactPaths(await this.readLatestLog(instanceId)));
    }
    await fs.promises.writeFile(file, parts.join("\n"), "utf8");
    return { message: "诊断包已导出", path: file };
  }

  private saveServer(params: Record<string, unknown>): unknown {
    const address = asString(params.address);
    if (!address) throw new ValidationError("服务器地址不能为空");
    const existing = this.state.servers.find((item) => item.address === address);
    const next: ToolkitServer = {
      id: existing?.id ?? crypto.randomUUID(),
      name: asString(params.name) || address,
      address,
      group: asString(params.group) || "默认",
      note: asString(params.note),
      favorite: params.favorite === true || existing?.favorite === true,
      lastError: existing?.lastError ?? null,
      lastLatencyMs: existing?.lastLatencyMs ?? null,
    };
    this.state.servers = [next, ...this.state.servers.filter((item) => item.id !== next.id)].slice(0, 80);
    this.persist();
    return { message: "服务器已保存", server: next };
  }

  private importServers(text: string, filePath: string): unknown {
    let raw = text;
    if (!raw && filePath) {
      raw = fs.readFileSync(filePath, "utf8");
    }
    if (!raw) throw new ValidationError("没有可导入的服务器列表");
    const added: ToolkitServer[] = [];
    if (raw.trim().startsWith("[") || raw.trim().startsWith("{")) {
      const parsed = JSON.parse(raw) as unknown;
      const list = Array.isArray(parsed) ? parsed : [];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const address = asString((item as { address?: unknown; ip?: unknown }).address ?? (item as { ip?: unknown }).ip);
        if (!address) continue;
        added.push({
          id: crypto.randomUUID(),
          name: asString((item as { name?: unknown }).name) || address,
          address,
          group: asString((item as { group?: unknown }).group) || "导入",
          note: asString((item as { note?: unknown }).note),
          favorite: false,
          lastError: null,
          lastLatencyMs: null,
        });
      }
    } else {
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const [name, address] = trimmed.includes("|") ? trimmed.split("|") : [trimmed, trimmed];
        if (!address) continue;
        added.push({
          id: crypto.randomUUID(),
          name: (name ?? address).trim(),
          address: address.trim(),
          group: "导入",
          note: "",
          favorite: false,
          lastError: null,
          lastLatencyMs: null,
        });
      }
      if (added.length === 0) {
        const hosts = raw.match(/[a-z0-9.-]+\.[a-z]{2,}(?::\d{2,5})?/gi) ?? [];
        for (const host of hosts.slice(0, 40)) {
          added.push({
            id: crypto.randomUUID(),
            name: host,
            address: host,
            group: "导入",
            note: "从二进制列表提取",
            favorite: false,
            lastError: null,
            lastLatencyMs: null,
          });
        }
      }
    }
    this.state.servers = [...added, ...this.state.servers].slice(0, 80);
    this.persist();
    return { message: `已导入 ${added.length} 个服务器`, servers: this.state.servers };
  }

  private exportServers(): string {
    return this.state.servers.map((item) => `${item.name}|${item.address}|${item.group}|${item.note}`).join("\n");
  }

  private async pingAllServers(): Promise<unknown> {
    for (const server of this.state.servers) {
      const [host, portText] = server.address.split(":");
      try {
        const status = await pingServer(host ?? server.address, portText ? Number(portText) : undefined);
        server.lastLatencyMs = status.latencyMs ?? null;
        server.lastError = status.online ? null : (status.error ?? "离线");
      } catch (err) {
        server.lastError = err instanceof Error ? err.message : "查询失败";
      }
    }
    this.persist();
    return { message: "已刷新全部服务器", servers: this.state.servers };
  }

  private discoverLan(): Promise<unknown> {
    return new Promise((resolve) => {
      const found: Array<{ motd: string; address: string }> = [];
      const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
      const finish = (): void => {
        try { socket.close(); } catch { /* already closed */ }
        resolve({ message: found.length ? `发现 ${found.length} 个局域网房间` : "没有发现局域网房间", rooms: found });
      };
      const timer = setTimeout(finish, 1800);
      socket.on("message", (msg, rinfo) => {
        const text = msg.toString("utf8");
        const motd = /\[MOTD\](.*?)\[\/MOTD\]/.exec(text)?.[1] ?? text.slice(0, 80);
        const port = /\[AD\](.*?)\[\/AD\]/.exec(text)?.[1] ?? "25565";
        found.push({ motd, address: `${rinfo.address}:${port}` });
      });
      socket.on("error", () => {
        clearTimeout(timer);
        finish();
      });
      try {
        socket.bind(4445, () => {
          try { socket.addMembership("224.0.2.60"); } catch { /* some adapters reject multicast */ }
        });
      } catch {
        clearTimeout(timer);
        finish();
      }
    });
  }

  private async lookupSrv(host: string): Promise<unknown> {
    if (!host) throw new ValidationError("需要服务器域名");
    try {
      const records = await dns.resolveSrv(`_minecraft._tcp.${host}`);
      return { message: `找到 ${records.length} 条 SRV 记录`, records };
    } catch (err) {
      return { message: err instanceof Error ? err.message : "没有 SRV 记录", records: [] };
    }
  }

  private async javaDetails(): Promise<unknown> {
    const runtimes = await this.c.java.list();
    const marked = new Set(this.state.unavailableJava);
    return {
      message: `检测到 ${runtimes.length} 个 Java`,
      runtimes: runtimes.map((item) => ({
        ...item,
        available: item.available !== false && !marked.has(item.path),
        markedUnavailable: marked.has(item.path),
      })),
    };
  }

  private markJava(javaPath: string, unavailable: boolean): unknown {
    if (!javaPath) throw new ValidationError("需要 Java 路径");
    const set = new Set(this.state.unavailableJava);
    if (unavailable) set.add(javaPath);
    else set.delete(javaPath);
    this.state.unavailableJava = [...set];
    this.persist();
    return { message: unavailable ? "已标记为不可用" : "已取消不可用标记", path: javaPath };
  }

  private retryFailedDownloads(): unknown {
    const failed = this.c.downloads.listTasks().filter((task) => task.status === "failed" && task.urls && task.urls.length > 0);
    let retried = 0;
    for (const task of failed) {
      this.c.downloadManager.enqueue({
        urls: task.urls ?? [],
        dest: task.dest,
        kind: task.kind,
        ...(task.provider ? { provider: task.provider } : {}),
        ...(task.priority !== undefined ? { priority: task.priority } : {}),
      });
      retried += 1;
    }
    return { message: retried ? `已重试 ${retried} 个失败任务` : "没有可重试的失败任务", retried };
  }

  private setDownloadPriority(taskId: string, priority: number): unknown {
    if (!taskId) throw new ValidationError("需要任务编号");
    this.state.downloadPriority[taskId] = priority;
    this.c.downloadManager.setPriority(taskId, priority);
    this.persist();
    return { message: `任务优先级已设为 ${priority}`, taskId, priority };
  }

  private async clearTempDownloads(): Promise<unknown> {
    const roots = [this.c.config.cacheDir, this.c.config.dataDir];
    let removed = 0;
    for (const root of roots) {
      let entries: string[] = [];
      try {
        entries = await fs.promises.readdir(root);
      } catch {
        continue;
      }
      for (const name of entries) {
        if (!name.endsWith(".part") && !name.endsWith(".tmp") && !name.endsWith(".download")) continue;
        try {
          await fs.promises.unlink(path.join(root, name));
          removed += 1;
        } catch {
          /* skip */
        }
      }
    }
    return { message: `已清理 ${removed} 个临时文件`, removed };
  }

  private controlAllDownloads(action: "pause" | "resume" | "cancel"): unknown {
    const tasks = this.c.downloads.listTasks();
    let changed = 0;
    for (const task of tasks) {
      const ok = action === "pause"
        ? this.c.downloads.pauseTask(task.taskId)
        : action === "resume"
          ? this.c.downloads.resumeTask(task.taskId)
          : this.c.downloads.cancelTask(task.taskId);
      if (ok) changed += 1;
    }
    return { message: `已${action === "pause" ? "暂停" : action === "resume" ? "恢复" : "取消"} ${changed} 个任务`, changed };
  }

  private setSpeedLimit(kBps: number): unknown {
    this.state.speedLimitKBps = Math.max(0, Math.floor(kBps));
    setDownloadSpeedLimitBps(this.state.speedLimitKBps * 1024);
    this.persist();
    void this.c.settings.update({ downloadSpeedLimitKBps: this.state.speedLimitKBps });
    return { message: this.state.speedLimitKBps ? `下载限速 ${this.state.speedLimitKBps} KB/s` : "已取消下载限速", kBps: this.state.speedLimitKBps };
  }

  private setBackupRetention(count: number): unknown {
    this.state.backupRetention = Math.min(50, Math.max(1, Math.floor(count)));
    this.state.backupRetentionEnabled = true;
    this.persist();
    return { message: `自动备份最多保留 ${this.state.backupRetention} 份`, count: this.state.backupRetention };
  }

  private async backupWorldsOnly(instanceId: string): Promise<unknown> {
    const instance = await this.c.instances.require(instanceId);
    const gameDir = this.c.instances.gameDirectoryOf(instance);
    const destRoot = path.join(this.c.config.dataDir, "backups", instanceId, `worlds-${Date.now()}`);
    const excluded = nestedLauncherDirs(this.c.config, gameDir);
    if (["saves", "config"].some((folder) => isStrictlyInside(path.join(gameDir, folder), destRoot))) {
      throw new ValidationError("备份目录位于游戏数据目录内，已中止备份");
    }
    await fs.promises.mkdir(destRoot, { recursive: true });
    for (const folder of ["saves", "config", "options.txt"]) {
      const src = path.join(gameDir, folder);
      if (!fs.existsSync(src)) continue;
      await fs.promises.cp(src, path.join(destRoot, folder), { recursive: true, filter: (from) => !isExcludedPath(excluded, from) });
    }
    this.state.worldsOnlyBackup = true;
    this.persist();
    return { message: "已备份世界与配置", path: destRoot };
  }

  private setBackupSchedule(hours: number): unknown {
    this.state.scheduledBackupHours = Math.max(0, Math.floor(hours));
    this.state.scheduledBackupSince = this.state.scheduledBackupHours ? Date.now() : 0;
    this.persist();
    return { message: this.state.scheduledBackupHours ? `每 ${this.state.scheduledBackupHours} 小时备份一次` : "已关闭定时备份", hours: this.state.scheduledBackupHours };
  }

  private async pruneBackups(instanceId: string): Promise<unknown> {
    const list = await this.c.backups.list(instanceId);
    const extra = list.slice(this.state.backupRetention);
    for (const item of extra) await this.c.backups.remove(instanceId, item.id);
    return { message: `已删除 ${extra.length} 份过期备份`, removed: extra.length };
  }

  private async cleanDir(dir: string, label: string): Promise<unknown> {
    if (!fs.existsSync(dir)) return { message: `${label}不存在`, removed: 0 };
    const before = await dirSize(dir);
    await fs.promises.rm(dir, { recursive: true, force: true });
    await fs.promises.mkdir(dir, { recursive: true });
    return { message: `已清理${label}，释放 ${before.bytes} 字节`, removed: before.files };
  }

  private async cleanOldVersions(): Promise<unknown> {
    const versionsDir = path.join(this.c.config.dataDir, "versions");
    if (!fs.existsSync(versionsDir)) return { message: "没有共享版本目录", removed: 0 };
    const instances = await this.c.instances.list();
    const keep = new Set(instances.map((item) => item.minecraftVersion));
    let removed = 0;
    for (const name of await fs.promises.readdir(versionsDir)) {
      if (keep.has(name)) continue;
      await fs.promises.rm(path.join(versionsDir, name), { recursive: true, force: true });
      removed += 1;
    }
    return { message: `已清理 ${removed} 个未使用版本`, removed };
  }

  private async dataInfo(): Promise<unknown> {
    const disk = await dirSize(this.c.config.dataDir);
    return {
      message: "已读取数据目录",
      dataDir: this.c.config.dataDir,
      instancesDir: this.c.config.instancesDir,
      cacheDir: this.c.config.cacheDir,
      disk,
      proxy: this.state.httpProxy,
    };
  }

  private async migrateData(target: string): Promise<unknown> {
    if (!target) throw new ValidationError("需要目标目录");
    const dest = path.resolve(target);
    if (dest === path.resolve(this.c.config.dataDir)) throw new ValidationError("目标目录不能与当前数据目录相同");
    await fs.promises.mkdir(dest, { recursive: true });
    await fs.promises.cp(this.c.config.dataDir, dest, { recursive: true });
    const pointer = path.join(this.c.config.dataDir, "migrated-to.txt");
    await fs.promises.writeFile(pointer, dest, "utf8");
    return { message: `数据已复制到 ${dest}。重启前请把 DATA_DIR 指到新目录。`, target: dest };
  }

  private setProxy(url: string | null): unknown {
    if (url) {
      if (url.length > 512) throw new ValidationError("代理地址过长");
      normalizeProxyUrl(url);
    }
    applyProxy(url);
    this.state.httpProxy = url;
    this.persist();
    void this.c.settings.update({ httpProxy: url }).catch((err: unknown) => this.c.logger.warn({ err }, "failed to persist proxy"));
    return { message: url ? `已设置代理 ${url}` : "已清除代理", proxy: url };
  }

  private detectProxy(): unknown {
    const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy || this.state.httpProxy;
    return { message: proxy ? `当前代理 ${proxy}` : "未检测到系统代理", proxy: proxy ?? null };
  }

  private saveGroup(params: Record<string, unknown>): unknown {
    const name = asString(params.name);
    if (!name) throw new ValidationError("分组名称不能为空");
    const ids = Array.isArray(params.instanceIds) ? params.instanceIds.map(String) : [];
    const group = { id: asString(params.id) || crypto.randomUUID(), name, instanceIds: ids };
    this.state.groups = [group, ...this.state.groups.filter((item) => item.id !== group.id)];
    this.persist();
    return { message: `分组「${name}」已保存`, group };
  }

  private pinInstance(instanceId: string, pinned: boolean): unknown {
    if (!instanceId) throw new ValidationError("需要实例");
    const set = new Set(this.state.pinnedInstanceIds);
    if (pinned) set.add(instanceId);
    else set.delete(instanceId);
    this.state.pinnedInstanceIds = [...set];
    this.persist();
    return { message: pinned ? "已固定到启动条" : "已取消固定", pinned: this.state.pinnedInstanceIds };
  }

  private async batchMemory(memoryMaxMb: number, ids?: string[]): Promise<unknown> {
    const instances = await this.c.instances.list();
    const targets = ids && ids.length > 0 ? instances.filter((item) => ids.includes(item.id)) : instances;
    for (const instance of targets) {
      await this.c.instances.update(instance.id, { memoryMaxMb });
    }
    return { message: `已把 ${targets.length} 个实例的内存改为 ${memoryMaxMb} MB`, count: targets.length };
  }

  private async scanLegacyLaunchers(): Promise<unknown> {
    const home = os.homedir();
    const candidates = [
      path.join(home, "AppData", "Roaming", ".minecraft"),
      path.join(home, "AppData", "Roaming", ".hmcl"),
      path.join(home, "AppData", "Roaming", "HMCL"),
      path.join(home, ".minecraft"),
    ];
    const found = [];
    for (const dir of candidates) {
      if (!fs.existsSync(dir)) continue;
      const versions = fs.existsSync(path.join(dir, "versions")) ? fs.readdirSync(path.join(dir, "versions")).slice(0, 12) : [];
      found.push({ path: dir, versions });
    }
    return { message: found.length ? `发现 ${found.length} 个旧启动器目录` : "没有发现 HMCL / PCL / 官方目录", found };
  }

  private async instanceDisk(instanceId: string): Promise<unknown> {
    const instance = await this.c.instances.get(instanceId);
    const size = await dirSize(instance.gameDir);
    return { message: `${instance.name} 占用 ${size.bytes} 字节`, ...size, gameDir: instance.gameDir };
  }

  private async exportInstanceList(): Promise<unknown> {
    const instances = await this.c.instances.list();
    return {
      message: `已导出 ${instances.length} 个实例`,
      instances: instances.map((item) => ({
        id: item.id,
        name: item.name,
        minecraftVersion: item.minecraftVersion,
        loader: item.loader,
        memoryMaxMb: item.memoryMaxMb,
      })),
    };
  }

  private async toggleFavorite(instanceId: string): Promise<unknown> {
    const instance = await this.c.instances.get(instanceId);
    const next = await this.c.instances.update(instanceId, { favorite: !instance.favorite });
    return { message: next.favorite ? "已收藏实例" : "已取消收藏", favorite: next.favorite };
  }

  private async setNote(instanceId: string, note: string): Promise<unknown> {
    await this.c.instances.update(instanceId, { notes: note || null });
    return { message: "实例备注已保存", note };
  }

  private async addTag(instanceId: string, tag: string): Promise<unknown> {
    if (!tag) throw new ValidationError("标签不能为空");
    const instance = await this.c.instances.get(instanceId);
    const tags = [...new Set([...instance.tags, tag])].slice(0, 32);
    await this.c.instances.update(instanceId, { tags });
    return { message: `已添加标签 ${tag}`, tags };
  }

  private async recommendContent(instanceId: string): Promise<unknown> {
    const instance = await this.c.instances.get(instanceId);
    const result = await this.c.market.search("modrinth", {
      query: instance.loader === "vanilla" ? "optimization" : instance.loader,
      type: "mod",
      mcVersion: instance.minecraftVersion,
      ...(instance.loader === "vanilla" ? {} : { loader: instance.loader }),
      limit: 8,
    });
    return { message: `按 ${instance.minecraftVersion} / ${instance.loader} 推荐了 ${result.items.length} 项`, items: result.items };
  }

  private previewPack(filePath: string): unknown {
    if (!filePath || !fs.existsSync(filePath)) throw new ValidationError("整合包路径无效");
    const AdmZip = require("adm-zip") as typeof import("adm-zip");
    const zip = new AdmZip(filePath);
    const names = zip.getEntries().map((entry) => entry.entryName);
    const mods = names.filter((name) => /(^|\/)mods\/.+\.jar$/i.test(name));
    return { message: `清单中有 ${mods.length} 个模组`, files: names.slice(0, 80), mods };
  }

  private comparePacks(left: string, right: string): unknown {
    const preview = (file: string): string[] => {
      const data = this.previewPack(file) as { mods: string[] };
      return data.mods;
    };
    const a = new Set(preview(left));
    const b = new Set(preview(right));
    const onlyLeft = [...a].filter((item) => !b.has(item));
    const onlyRight = [...b].filter((item) => !a.has(item));
    return { message: `左侧独有 ${onlyLeft.length}，右侧独有 ${onlyRight.length}`, onlyLeft, onlyRight };
  }

  private async accountSkins(accountId: string): Promise<unknown> {
    const accounts = await this.c.auth.listAccounts();
    const account = accountId ? accounts.find((item) => item.id === accountId) : accounts[0];
    if (!account) throw new ValidationError("还没有账户");
    const profile = account.profiles.find((item) => item.isActive) ?? account.profiles[0];
    return {
      message: profile ? `当前角色 ${profile.name}` : "该账户没有角色档案",
      account: { id: account.id, username: account.username, type: account.type },
      profile,
    };
  }

  private async cachedNews(): Promise<unknown> {
    const feed = await loadJavaNews();
    if (feed.source === "mojang") {
      this.state.newsCache = feed;
      this.persist();
      return { message: "已缓存最近动态", feed, cached: false };
    }
    if (this.state.newsCache) return { message: "正在显示离线缓存的动态", feed: this.state.newsCache, cached: true };
    return { message: "没有可用的动态缓存", feed, cached: false };
  }

  private async newsSummary(): Promise<unknown> {
    const cached = await this.cachedNews() as { feed: { featured?: { title: string; excerpt: string; kindLabel: string } | null } };
    const featured = cached.feed?.featured;
    if (!featured) return { message: "没有可摘要的更新说明", summary: "" };
    return { message: "已生成中文摘要", summary: chineseNewsSummary(featured.title, featured.excerpt, featured.kindLabel) };
  }

  private async hashFile(filePath: string, algorithm: string): Promise<unknown> {
    if (!filePath || !fs.existsSync(filePath)) throw new ValidationError("文件不存在");
    const hash = crypto.createHash(algorithm === "sha256" ? "sha256" : "sha1");
    hash.update(await fs.promises.readFile(filePath));
    return { message: `${algorithm} 已计算`, hash: hash.digest("hex"), algorithm };
  }

  private offlineUuid(name: string): unknown {
    const hash = crypto.createHash("md5").update(`OfflinePlayer:${name}`).digest();
    hash[6] = (hash[6]! & 0x0f) | 0x30;
    hash[8] = (hash[8]! & 0x3f) | 0x80;
    const hex = hash.toString("hex");
    const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    return { message: `${name} 的离线 UUID 已生成`, uuid };
  }

  private async launchProfile(instanceId: string, accountId: string): Promise<unknown> {
    const accounts = await this.c.auth.listAccounts();
    const account = accountId || accounts[0]?.id;
    if (!account) throw new ValidationError("需要账户才能预览启动配置");
    const result = await this.c.launch.launch({ instanceId, accountId: account, dryRun: true });
    return { message: "已生成启动配置", command: result.command, preflight: result.preflight };
  }

  private stopAll(): unknown {
    const sessions = this.c.launch.listSessions();
    let stopped = 0;
    for (const session of sessions) {
      if (this.c.processes.stop(session.sessionId)) stopped += 1;
    }
    return { message: `已请求停止 ${stopped} 个实例`, stopped };
  }

  private async systemInfo(): Promise<Record<string, unknown>> {
    return {
      totalMemMb: Math.round(os.totalmem() / 1024 / 1024),
      freeMemMb: Math.round(os.freemem() / 1024 / 1024),
      platform: process.platform,
      release: os.release(),
      hostname: os.hostname(),
    };
  }

  private markUsed(id: string): unknown {
    if (!id) return { message: "未记录", usage: this.state.featureUsage };
    this.state.featureUsage[id] = (this.state.featureUsage[id] ?? 0) + 1;
    this.persist();
    return { message: "已记录使用", usage: this.state.featureUsage[id] };
  }
}

export function resetToolkitStateForTests(dataDir: string): void {
  saveToolkitState(dataDir, defaultToolkitState());
}
