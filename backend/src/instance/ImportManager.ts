import fs from "node:fs";
import path from "node:path";
import type AdmZip from "adm-zip";
import { z } from "zod";
import { AppConfig } from "../config/env.js";
import { Logger } from "../config/logger.js";
import { EventBus, Events } from "../websocket/events.js";
import { InstanceService, InstanceDto, instanceCreateSchema } from "../services/instance-service.js";
import { ValidationError, AppError } from "../errors/index.js";
import { resolveInside } from "../utils/paths.js";
import { ExtractBudget } from "../utils/zip-safety.js";
import { DownloadManager } from "../core/download/download-manager.js";

export interface ImportOptions {
  name?: string;
  /** Delete the partially created instance when a market install fails. */
  cleanupOnFailure?: boolean;
  /** Source label for download events (modrinth / curseforge / mrpack). */
  provider?: string;
}

export interface ImportResult {
  instance: InstanceDto;
  format: "md3" | "mrpack" | "curseforge" | "technic" | "ftb";
  fileCount: number;
  /** Shared game files must be installed and verified after import. */
  pendingInstall: boolean;
}

export interface CurseForgeResolvedFile {
  url: string;
  fileName: string;
  size?: number;
  sha1?: string;
  folder?: string;
}

export type CurseForgeFileResolver = (projectId: number, fileId: number) => Promise<CurseForgeResolvedFile>;

interface Md3Manifest {
  format: "md3-instance";
  version: number;
  name?: string;
  minecraftVersion?: string;
  loader?: string;
  loaderVersion?: string | null;
}

const mrpackFileSchema = z.object({
  path: z.string().min(1),
  hashes: z.record(z.string(), z.string()).optional(),
  env: z.object({ client: z.enum(["required", "optional", "unsupported"]).optional(), server: z.string().optional() }).optional(),
  downloads: z.array(z.string().url()).optional(),
  fileSize: z.number().int().nonnegative().optional(),
});

const mrpackSchema = z.object({
  formatVersion: z.literal(1),
  game: z.literal("minecraft"),
  name: z.string().optional(),
  versionId: z.string().optional(),
  summary: z.string().optional(),
  dependencies: z.record(z.string(), z.string().min(1)),
  files: z.array(mrpackFileSchema),
});

const curseForgeManifestSchema = z.object({
  minecraft: z.object({
    version: z.string().min(1),
    modLoaders: z.array(z.object({
      id: z.string().min(1),
      primary: z.boolean().optional(),
    })).optional(),
  }),
  manifestType: z.string().optional(),
  name: z.string().optional(),
  files: z.array(z.object({
    projectID: z.number().int().positive(),
    fileID: z.number().int().positive(),
    required: z.boolean().optional(),
  })).optional(),
  overrides: z.string().optional(),
});

const CONTENT_FOLDERS = new Set(["mods", "resourcepacks", "shaderpacks", "saves", "datapacks"]);

/**
 * Imports an exported MD3 instance pack (`.zip` with pack.json) or a Modrinth
 * `.mrpack` into a brand new instance.
 *
 * Instance exports do not include the shared game cache: all imports require
 * an installation/verification step before the instance can be marked ready.
 * mrpack files are downloaded with size/hash verification and written inside
 * the instance sandbox; client-unsupported entries are skipped.
 */
export class ImportManager {
  constructor(
    private readonly config: AppConfig,
    private readonly instances: InstanceService,
    private readonly bus: EventBus,
    private readonly logger: Logger,
    private readonly downloads?: DownloadManager,
    private readonly resolveCurseForgeFile?: CurseForgeFileResolver,
  ) {}

  async importFrom(
    archivePath: string,
    originalName: string,
    opts: ImportOptions = {},
  ): Promise<ImportResult> {
    const AdmZip = (await import("adm-zip")).default;
    let zip: InstanceType<typeof AdmZip>;
    try {
      zip = new AdmZip(archivePath);
    } catch {
      throw new AppError("VALIDATION_ERROR", "无法打开的压缩包文件", 400);
    }
    const entries = zip.getEntries();
    const names = new Set(entries.map((e) => e.entryName.replace(/\\/g, "/")));

    const hasPack = names.has("pack.json") || names.has("./pack.json");
    const hasMrpackIndex = names.has("modrinth.index.json") || names.has("./modrinth.index.json");
    const isMrpack = originalName.toLowerCase().endsWith(".mrpack") || hasMrpackIndex;
    const curseForgeRoot = this.findCurseForgeRoot(names);

    if (isMrpack && !hasPack) {
      return this.importMrpack(zip, entries, opts);
    }
    if (hasPack) {
      return this.importMd3(zip, entries, names, opts);
    }
    if (curseForgeRoot !== null) {
      return this.importCurseForge(zip, entries, curseForgeRoot, opts);
    }
    throw new ValidationError("无法识别的实例包格式（需要 MD3 包、Modrinth .mrpack 或 CurseForge zip）。Technic / FTB 请使用链接或项目 ID 导入。");
  }

  /** Whether importFrom recognises the archive, so callers can avoid masking real import errors. */
  async isStandardPack(archivePath: string): Promise<boolean> {
    const AdmZip = (await import("adm-zip")).default;
    let names: Set<string>;
    try { names = new Set(new AdmZip(archivePath).getEntries().map((e) => e.entryName.replace(/\\/g, "/"))); }
    catch { throw new AppError("VALIDATION_ERROR", "无法打开的压缩包文件", 400); }
    return ["pack.json", "./pack.json", "modrinth.index.json", "./modrinth.index.json"].some((n) => names.has(n)) ||
      this.findCurseForgeRoot(names) !== null;
  }

  private async importMd3(
    zip: InstanceType<any>,
    entries: ReturnType<InstanceType<any>["getEntries"]>,
    names: Set<string>,
    opts: ImportOptions,
  ): Promise<ImportResult> {
    const packEntry = zip.getEntry("pack.json") ?? zip.getEntry("./pack.json");
    let manifest: Md3Manifest;
    try {
      if (!packEntry || packEntry.header.size > 4 * 1024 * 1024) throw new Error("invalid manifest");
      const packData = packEntry.getData();
      if (packData.length > 4 * 1024 * 1024) throw new Error("manifest too large");
      manifest = JSON.parse(packData.toString("utf8")) as Md3Manifest;
    } catch {
      throw new ValidationError("实例包内 pack.json 损坏");
    }
    if (!manifest || manifest.format !== "md3-instance" || manifest.version !== 1 ||
        typeof manifest.minecraftVersion !== "string" || !manifest.minecraftVersion.trim() ||
        (manifest.loader !== undefined && !["vanilla", "fabric", "forge", "neoforge", "quilt", "liteloader"].includes(manifest.loader))) {
      throw new ValidationError("不是有效的 MD3 实例包");
    }

    const name = opts.name?.trim() || manifest.name || "导入的实例";
    const budget = new ExtractBudget();
    const base = path.resolve(this.config.instancesDir, "__import_validation__");
    const selected = (entries as AdmZip.IZipEntry[]).flatMap((entry) => {
      const rel = entry.entryName.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
      if (rel === "pack.json" || rel === "") return [];
      budget.reserve(entry);
      if (resolveInside(base, rel) === base) throw new ValidationError("实例包包含无效路径");
      return [{ entry, rel }];
    });
    const matched = await this.createFor(name, manifest.minecraftVersion, manifest.loader || "vanilla", manifest.loaderVersion);
    const instanceRoot = this.instanceRoot(matched.id);
    let fileCount = 0;
    try {
      for (const { entry, rel } of selected) {
        const safe = resolveInside(instanceRoot, rel);
        if (entry.isDirectory) {
          fs.mkdirSync(safe, { recursive: true });
          continue;
        }
        fileCount += 1;
        fs.mkdirSync(path.dirname(safe), { recursive: true });
        fs.writeFileSync(safe, this.readEntryData(entry, budget));
      }
    } catch (err) {
      await this.markImportFailure(matched.id, err);
      throw err;
    }

    this.publish(matched.id);
    return { instance: await this.instances.get(matched.id), format: "md3", fileCount, pendingInstall: true };
  }

  private async importMrpack(
    zip: InstanceType<any>,
    entries: ReturnType<InstanceType<any>["getEntries"]>,
    opts: ImportOptions,
  ): Promise<ImportResult> {
    const indexEntry = zip.getEntry("modrinth.index.json") ?? zip.getEntry("./modrinth.index.json");
    let raw: unknown;
    try {
      if (!indexEntry || indexEntry.header.size > 4 * 1024 * 1024) throw new Error("invalid index");
      const indexData = indexEntry.getData();
      if (indexData.length > 4 * 1024 * 1024) throw new Error("index too large");
      raw = JSON.parse(indexData.toString("utf8")) as unknown;
    } catch {
      throw new ValidationError("mrpack 的 modrinth.index.json 损坏或过大");
    }
    const parsed = mrpackSchema.safeParse(raw);
    if (!parsed.success || !parsed.data.dependencies.minecraft?.trim()) {
      throw new ValidationError("mrpack 索引不符合 Minecraft 整合包格式，或缺少 Minecraft 版本");
    }
    const index = parsed.data;
    const loaderKeys: Record<string, string> = {
      "fabric-loader": "fabric", "quilt-loader": "quilt", forge: "forge", neoforge: "neoforge",
    };
    const loaders = Object.entries(index.dependencies).filter(([key]) => key !== "minecraft");
    if (loaders.length > 1 || loaders.some(([key, value]) => !loaderKeys[key] || typeof value !== "string" || !value.trim())) {
      throw new ValidationError("整合包包含不支持或多个加载器依赖");
    }
    const [loaderKey, loaderVersion] = loaders[0] ?? [];
    const loader = loaderKey ? loaderKeys[loaderKey]! : "vanilla";
    const name = opts.name?.trim() || (typeof index.name === "string" ? index.name : "") || "导入的实例";

    // Validate all destinations and budgets before creating an instance.
    const budget = new ExtractBudget();
    const selected = (entries as AdmZip.IZipEntry[]).map((entry) => {
      const raw = entry.entryName.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
      const prefix = raw.startsWith("overrides/") ? "overrides/" : raw.startsWith("client-overrides/") ? "client-overrides/" : null;
      if (!prefix) return null;
      const rel = raw.slice(prefix.length);
      if (!rel) return null;
      budget.reserve(entry);
      // Use an arbitrary absolute base here; the actual destination is checked again later.
      const base = path.resolve(this.config.instancesDir, "__import_validation__");
      const target = resolveInside(base, rel);
      if (target === base) throw new ValidationError("整合包包含无效路径");
      return { entry, rel, priority: prefix === "overrides/" ? 0 : 1 };
    }).filter((entry): entry is { entry: AdmZip.IZipEntry; rel: string; priority: number } => entry !== null)
      .sort((a, b) => a.priority - b.priority);
    // Resolve every client file destination before creating an instance so a
    // traversal path can never leave a half-imported pack behind.
    const clientFiles = index.files
      .filter((file) => file.env?.client !== "unsupported")
      .map((file) => {
        const dest = resolveInside(path.resolve(this.config.instancesDir, "__mrpack_validation__"), file.path);
        if (dest === path.resolve(this.config.instancesDir, "__mrpack_validation__")) {
          throw new ValidationError("整合包包含无效文件路径");
        }
        if (!file.downloads || file.downloads.length === 0) {
          throw new ValidationError(`整合包文件缺少下载地址：${file.path}`);
        }
        return { ...file, downloads: file.downloads };
      });
    if (clientFiles.length > 0 && !this.downloads) {
      throw new ValidationError("此整合包需要下载客户端文件，但下载服务不可用");
    }

    const matched = await this.createFor(name, index.dependencies.minecraft!, loader, loaderVersion);
    const gameRoot = this.instances.gameDirectory(matched.id);
    let fileCount = 0;
    try {
      for (const { entry, rel } of selected) {
        const safe = resolveInside(gameRoot, rel);
        if (entry.isDirectory) {
          fs.mkdirSync(safe, { recursive: true });
          continue;
        }
        fileCount += 1;
        fs.mkdirSync(path.dirname(safe), { recursive: true });
        fs.writeFileSync(safe, this.readEntryData(entry, budget));
      }
      for (const file of clientFiles) {
        const dest = resolveInside(gameRoot, file.path);
        if (fs.existsSync(dest)) throw new ValidationError(`整合包文件冲突：${file.path}`);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const hash = file.hashes?.sha512
          ? { algorithm: "sha512" as const, value: file.hashes.sha512 }
          : file.hashes?.sha1
            ? { algorithm: "sha1" as const, value: file.hashes.sha1 }
            : null;
        const { outcome } = this.downloads!.enqueue({
          urls: file.downloads,
          dest,
          ...(hash ? { checksum: hash } : {}),
          ...(file.fileSize && file.fileSize > 0 ? { size: file.fileSize } : {}),
          kind: "other",
          provider: opts.provider ?? "mrpack",
          context: { instanceId: matched.id, mrpack: true },
        });
        const result = await outcome;
        if (result.status !== "completed") {
          throw new ValidationError(`整合包文件下载失败：${file.path} (${result.snapshot.error ?? "unknown error"})`);
        }
        fileCount += 1;
      }
    } catch (err) {
      await this.markImportFailure(matched.id, err);
      if (opts.cleanupOnFailure) {
        await this.instances.delete(matched.id).catch((deleteErr: unknown) => {
          this.logger.error({ err: deleteErr, instanceId: matched.id }, "failed to clean up failed modpack import");
        });
      }
      throw err;
    }

    this.publish(matched.id);
    return {
      instance: await this.instances.get(matched.id),
      format: "mrpack",
      fileCount,
      pendingInstall: true,
    };
  }

  private findCurseForgeRoot(names: Set<string>): string | null {
    if (names.has("manifest.json") || names.has("./manifest.json")) return "";
    const matches = [...names]
      .map((name) => name.replace(/^(\.\/)+/, ""))
      .filter((name) => name === "manifest.json" || /^[^/]+\/manifest\.json$/.test(name));
    if (matches.length !== 1) return null;
    const only = matches[0]!;
    return only === "manifest.json" ? "" : only.slice(0, only.length - "manifest.json".length);
  }

  private async importCurseForge(
    zip: InstanceType<any>,
    entries: ReturnType<InstanceType<any>["getEntries"]>,
    root: string,
    opts: ImportOptions,
  ): Promise<ImportResult> {
    const manifestEntry = zip.getEntry(`${root}manifest.json`) ?? zip.getEntry(`./${root}manifest.json`);
    let raw: unknown;
    try {
      if (!manifestEntry || manifestEntry.header.size > 4 * 1024 * 1024) throw new Error("invalid manifest");
      const data = manifestEntry.getData();
      if (data.length > 4 * 1024 * 1024) throw new Error("manifest too large");
      raw = JSON.parse(data.toString("utf8")) as unknown;
    } catch {
      throw new ValidationError("CurseForge 整合包的 manifest.json 损坏或过大");
    }
    const parsed = curseForgeManifestSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError("不是有效的 CurseForge 整合包");
    const manifest = parsed.data;
    if (manifest.manifestType && manifest.manifestType !== "minecraftModpack") {
      throw new ValidationError("该压缩包不是 Minecraft 整合包");
    }
    const loaders = manifest.minecraft.modLoaders ?? [];
    const primary = loaders.find((loader) => loader.primary) ?? loaders[0];
    const resolvedLoader = primary ? parseCurseForgeLoader(primary.id) : { loader: "vanilla", version: null };
    if (primary && !resolvedLoader) throw new ValidationError(`不支持的加载器：${primary.id}`);
    const loader = resolvedLoader?.loader ?? "vanilla";
    const loaderVersion = resolvedLoader?.version ?? null;
    const name = opts.name?.trim() || manifest.name?.trim() || "导入的实例";
    const overridesDir = (manifest.overrides?.trim() || "overrides").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!overridesDir || overridesDir.includes("..")) throw new ValidationError("整合包 overrides 路径无效");

    const requiredFiles = (manifest.files ?? []).filter((file) => file.required !== false);
    if (requiredFiles.length > 0 && !this.resolveCurseForgeFile) {
      throw new ValidationError("导入 CurseForge 整合包需要配置 CURSEFORGE_API_KEY，以便解析模组下载地址");
    }
    if (requiredFiles.length > 0 && !this.downloads) {
      throw new ValidationError("此整合包需要下载客户端文件，但下载服务不可用");
    }

    const budget = new ExtractBudget();
    const prefix = `${root}${overridesDir}/`;
    const selected = (entries as AdmZip.IZipEntry[]).flatMap((entry) => {
      const rawName = entry.entryName.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
      if (!rawName.startsWith(prefix)) return [];
      const rel = rawName.slice(prefix.length);
      if (!rel) return [];
      budget.reserve(entry);
      const base = path.resolve(this.config.instancesDir, "__import_validation__");
      if (resolveInside(base, rel) === base) throw new ValidationError("整合包包含无效路径");
      return [{ entry, rel }];
    });

    const matched = await this.createFor(name, manifest.minecraft.version, loader, loaderVersion);
    const gameRoot = this.instances.gameDirectory(matched.id);
    let fileCount = 0;
    try {
      for (const { entry, rel } of selected) {
        const safe = resolveInside(gameRoot, rel);
        if (entry.isDirectory) {
          fs.mkdirSync(safe, { recursive: true });
          continue;
        }
        fileCount += 1;
        fs.mkdirSync(path.dirname(safe), { recursive: true });
        fs.writeFileSync(safe, this.readEntryData(entry, budget));
      }
      for (const file of requiredFiles) {
        let resolved: CurseForgeResolvedFile;
        try {
          resolved = await this.resolveCurseForgeFile!(file.projectID, file.fileID);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          throw new ValidationError(`无法解析 CurseForge 文件 ${file.projectID}/${file.fileID}：${message}`);
        }
        if (!resolved.url) throw new ValidationError(`CurseForge 文件 ${file.fileID} 没有下载地址`);
        const folder = resolved.folder && CONTENT_FOLDERS.has(resolved.folder) ? resolved.folder : "mods";
        const fileName = path.basename(resolved.fileName.replace(/\\/g, "/"));
        if (!fileName || fileName === "." || fileName === "..") {
          throw new ValidationError(`CurseForge 文件名无效：${resolved.fileName}`);
        }
        const dest = resolveInside(gameRoot, path.join(folder, fileName));
        if (fs.existsSync(dest)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const { outcome } = this.downloads!.enqueue({
          urls: [resolved.url],
          dest,
          ...(resolved.sha1 ? { checksum: { algorithm: "sha1" as const, value: resolved.sha1 } } : {}),
          ...(resolved.size && resolved.size > 0 ? { size: resolved.size } : {}),
          kind: "other",
          provider: opts.provider ?? "curseforge",
          context: { instanceId: matched.id, curseforge: true, projectId: file.projectID, fileId: file.fileID },
        });
        const result = await outcome;
        if (result.status !== "completed") {
          throw new ValidationError(`整合包文件下载失败：${fileName} (${result.snapshot.error ?? "unknown error"})`);
        }
        fileCount += 1;
      }
    } catch (err) {
      await this.markImportFailure(matched.id, err);
      if (opts.cleanupOnFailure) {
        await this.instances.delete(matched.id).catch((deleteErr: unknown) => {
          this.logger.error({ err: deleteErr, instanceId: matched.id }, "failed to clean up failed modpack import");
        });
      }
      throw err;
    }

    this.publish(matched.id);
    return {
      instance: await this.instances.get(matched.id),
      format: "curseforge",
      fileCount,
      pendingInstall: true,
    };
  }

  private async markImportFailure(instanceId: string, err: unknown): Promise<void> {
    const message = err instanceof Error ? err.message : String(err);
    try { await this.instances.setStatus(instanceId, "BROKEN", { lastError: `Import failed: ${message}` }); }
    catch (statusErr) { this.logger.error({ err: statusErr, instanceId }, "failed to record import failure"); }
  }

  /**
   * Reads one file entry into memory with bounded checks. The header-declared
   * size is re-checked before calling `getData()` (defence in depth against a
   * forged central directory) and the actual buffer length is committed to the
   * extraction budget afterwards, so a stream that inflates past its declared
   * size or the per-file / aggregate limits is rejected before it is written.
   */
  private readEntryData(entry: AdmZip.IZipEntry, budget: ExtractBudget): Buffer {
    const declared = entry.header?.size ?? 0;
    if (!Number.isSafeInteger(declared) || declared < 0 || declared > budget.maxEntryBytes) {
      throw new ValidationError(`压缩包条目大小声明无效或超过上限（${declared} 字节），已中止导入`);
    }
    let data: Buffer;
    try {
      data = entry.getData();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new ValidationError(`压缩包条目解压失败（${reason}），已中止导入`);
    }
    budget.commit(entry, data.length);
    return data;
  }

  async createLegacyInstance(
    name: string,
    minecraftVersion: string,
    loader: string,
    loaderVersion: string | null,
  ): Promise<InstanceDto> {
    const trimmed = name.trim().slice(0, 64) || "Imported Pack";
    return this.createFor(trimmed, minecraftVersion, loader, loaderVersion);
  }

  gameDirectory(instanceId: string): string {
    return this.instances.gameDirectory(instanceId);
  }

  async deleteInstance(instanceId: string): Promise<void> {
    await this.instances.delete(instanceId);
  }

  async extractArchiveIntoInstance(instanceId: string, archivePath: string, root = ""): Promise<number> {
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(archivePath);
    const gameRoot = this.instances.gameDirectory(instanceId);
    const budget = new ExtractBudget();
    let fileCount = 0;
    for (const entry of zip.getEntries()) {
      const full = entry.entryName.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
      if (!full.startsWith(root)) continue;
      const rel = full.slice(root.length);
      if (!rel || rel.endsWith("/")) continue;
      budget.reserve(entry);
      const safe = resolveInside(gameRoot, rel);
      fs.mkdirSync(path.dirname(safe), { recursive: true });
      fs.writeFileSync(safe, this.readEntryData(entry, budget));
      fileCount += 1;
    }
    return fileCount;
  }

  private async createFor(
    name: string,
    minecraftVersion: string,
    loader: string,
    loaderVersion: string | null | undefined,
  ): Promise<InstanceDto> {
    const parsed = instanceCreateSchema.safeParse({
      name,
      minecraftVersion,
      loader,
      ...(loaderVersion ? { loaderVersion } : {}),
    });
    if (!parsed.success) throw new ValidationError("实例包中的名称、版本或加载器信息无效");
    return this.instances.create(parsed.data);
  }

  private instanceRoot(instanceId: string): string {
    // Pass the raw segment to resolveInside (it joins + validates in one step).
    // Pre-joining an absolute path would make path.resolve() bypass `base`,
    // silently weakening the sandbox check if the call site ever changes.
    return resolveInside(this.config.instancesDir, instanceId);
  }

  private publish(instanceId: string): void {
    this.bus.publish(Events.INSTANCE_UPDATED, { id: instanceId, action: "imported" }, instanceId);
  }
}

export function normalizeLoader(loader: string): string {
  if (loader === "neoforge") return "neoforge";
  if (loader === "fabric" || loader === "forge" || loader === "quilt" || loader === "liteloader") return loader;
  return "vanilla";
}

/** Maps CurseForge loader ids such as `forge-47.2.0` or `forge-1.20.1-47.2.0`. */
export function parseCurseForgeLoader(id: string): { loader: string; version: string } | null {
  const trimmed = id.trim();
  const lower = trimmed.toLowerCase();
  const prefixes: Array<[string, string]> = [
    ["neoforge-", "neoforge"],
    ["fabric-", "fabric"],
    ["quilt-", "quilt"],
    ["forge-", "forge"],
    ["liteloader-", "liteloader"],
  ];
  for (const [prefix, loader] of prefixes) {
    if (!lower.startsWith(prefix)) continue;
    let version = trimmed.slice(prefix.length).trim();
    const mcPrefixed = version.match(/^\d+\.\d+(?:\.\d+)?-(.+)$/);
    if (mcPrefixed?.[1]) version = mcPrefixed[1];
    if (!version) return null;
    return { loader, version };
  }
  return null;
}
