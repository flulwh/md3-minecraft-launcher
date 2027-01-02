import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { DownloadError, ValidationError } from "../../errors/index.js";
import { DownloadManager } from "../download/download-manager.js";
import { ImportManager, ImportResult } from "../../instance/ImportManager.js";
import { InstallationManager } from "../../installation/manager.js";
import type { MarketProviderId } from "./models/market-item.js";
import { MarketService } from "./market-service.js";
import { downloadPublicPack, isPackArchiveName, parsePackSource } from "./pack-source.js";
import { assertPublicHttpsUrl } from "../../utils/public-url.js";
import { fetchFtbPack, fetchFtbVersion, fetchSolderBuild, fetchTechnicPack } from "./legacy-packs.js";
import { resolveInside } from "../../utils/paths.js";
import { detectTechnicLoader } from "./technic-loader.js";

export interface ModpackInstallResult extends ImportResult {
  provider: MarketProviderId | "technic" | "ftb";
  projectId: string;
  versionId: string;
  /** True once the normal installation engine has been kicked off. */
  installStarted: boolean;
}

/**
 * One-click modpack pipeline:
 *   resolve project/version → download .mrpack with hash verification →
 *   ImportManager creates the instance + downloads every referenced file →
 *   start the normal game/loader installation engine.
 *
 * The download and import stay outside the express request lifecycle; the
 * response carries the new instance and `installStarted` so the UI can navigate
 * to it while installation events stream over the websocket.
 */
export class ModpackInstaller {
  constructor(
    private readonly config: AppConfig,
    private readonly market: MarketService,
    private readonly downloads: DownloadManager,
    private readonly imports: ImportManager,
    private readonly installs: InstallationManager,
    private readonly logger: Logger,
  ) {}

  async install(
    provider: MarketProviderId,
    projectId: string,
    versionId: string,
    opts: { name?: string } = {},
  ): Promise<ModpackInstallResult> {
    const project = await this.market.project(provider, projectId);
    if (project.type !== "modpack") {
      throw new ValidationError(`Project '${project.name}' is ${project.type}, not a modpack`);
    }
    const version = (await this.market.versions(provider, projectId)).find((entry) => entry.id === versionId);
    if (!version) throw new ValidationError(`Market version '${versionId}' not found`);
    if (!version.fileUrl) throw new ValidationError("Modpack file has no downloadable URL");
    const fileName = path.basename(version.fileName || "pack.mrpack");
    if (!isPackArchiveName(fileName)) {
      throw new ValidationError(`Modpack file '${fileName}' is not an .mrpack or .zip archive`);
    }

    const staging = await fs.promises.mkdtemp(path.join(this.config.downloadsDir, ".modpack-"));
    const archive = path.join(staging, fileName);
    try {
      const { outcome } = this.downloads.enqueue({
        urls: [version.fileUrl],
        dest: archive,
        ...(version.hash ? { checksum: { algorithm: version.hash.algorithm, value: version.hash.value } } : {}),
        ...(version.fileSize > 0 ? { size: version.fileSize } : {}),
        kind: "other",
        provider,
        context: { projectId, versionId, market: true },
      });
      const result = await outcome;
      if (result.status !== "completed") {
        throw new DownloadError(`Failed to download modpack: ${result.snapshot.error ?? "unknown error"}`);
      }
      const imported = await this.imports.importFrom(archive, fileName, {
        ...(opts.name ? { name: opts.name } : {}),
        cleanupOnFailure: true,
        provider,
      });
      this.installs.start(imported.instance.id);
      this.logger.info({ provider, projectId, versionId, instanceId: imported.instance.id }, "modpack import started installation");
      return { ...imported, provider, projectId, versionId, installStarted: true };
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Imports from a pasted URL, Modrinth slug/URL, or CurseForge id/URL.
   * Market sources install the requested or latest pack file; direct HTTPS
   * archives are downloaded with SSRF checks, then handed to ImportManager.
   */
  async importSource(source: string, opts: { name?: string } = {}): Promise<ModpackInstallResult> {
    const parsed = parsePackSource(source);
    if (parsed.kind === "technic") return this.importTechnic(parsed.slug, opts);
    if (parsed.kind === "ftb") return this.importFtb(parsed.id, parsed.versionId, opts);
    if (parsed.kind === "url") {
      await assertPublicHttpsUrl(parsed.url);
      const staging = await fs.promises.mkdtemp(path.join(this.config.downloadsDir, ".modpack-"));
      try {
        const archive = path.join(staging, "pack.bin");
        const fileName = await downloadPublicPack(parsed.url, archive);
        const imported = await this.imports.importFrom(archive, fileName, {
          ...(opts.name ? { name: opts.name } : {}),
          cleanupOnFailure: true,
        });
        this.installs.start(imported.instance.id);
        return {
          ...imported,
          provider: imported.format === "curseforge" ? "curseforge" : imported.format === "technic" ? "technic" : imported.format === "ftb" ? "ftb" : "modrinth",
          projectId: "",
          versionId: "",
          installStarted: true,
        };
      } finally {
        await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
      }
    }

    let provider: MarketProviderId = parsed.kind;
    let project;
    try {
      project = await this.resolveProject(provider, parsed.id);
    } catch (err) {
      if (provider !== "modrinth") throw err;
      const curse = await this.market.findCurseForgeBySlug(parsed.id);
      if (!curse) throw err;
      provider = "curseforge";
      project = curse;
    }
    const versions = await this.market.versions(provider, project.id);
    const chosen = parsed.versionId
      ? versions.find((entry) => entry.id === parsed.versionId)
      : versions.find((entry) => isPackArchiveName(entry.fileName));
    if (!chosen) throw new ValidationError("找不到可导入的整合包文件");
    return this.install(provider, project.id, chosen.id, opts);
  }

  private async importTechnic(slug: string, opts: { name?: string }): Promise<ModpackInstallResult> {
    const pack = await fetchTechnicPack(slug);
    if (pack.downloadUrl) {
      const staging = await fs.promises.mkdtemp(path.join(this.config.downloadsDir, ".modpack-"));
      try {
        const archive = path.join(staging, "technic.zip");
        await this.downloadTo(pack.downloadUrl, archive, "technic");
        if (await this.imports.isStandardPack(archive)) {
          const imported = await this.imports.importFrom(archive, "technic.zip", {
            ...(opts.name ? { name: opts.name } : {}),
            cleanupOnFailure: true,
            provider: "technic",
          });
          this.installs.start(imported.instance.id);
          return { ...imported, provider: "technic", projectId: pack.slug, versionId: pack.version, installStarted: true };
        }
        if (!pack.minecraft) throw new ValidationError("Technic 压缩包无法按标准整合包解析，且缺少 Minecraft 版本");
        const detected = await detectTechnicLoader(archive, pack.minecraft);
        const instance = await this.imports.createLegacyInstance(opts.name || pack.name, pack.minecraft, detected.loader, detected.loaderVersion);
        let fileCount: number;
        try {
          fileCount = await this.imports.extractArchiveIntoInstance(instance.id, archive, detected.root);
        } catch (err) {
          await this.cleanupFailed(instance.id);
          throw err;
        }
        this.installs.start(instance.id);
        return { instance, format: "technic", fileCount, pendingInstall: true, provider: "technic", projectId: pack.slug, versionId: pack.version, installStarted: true };
      } finally {
        await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
      }
    }
    if (!pack.solder) throw new ValidationError("这个 Technic 整合包没有可下载的客户端文件");
    const build = await fetchSolderBuild(pack.solder, pack.slug, pack.version || undefined);
    const instance = await this.imports.createLegacyInstance(
      opts.name || pack.name,
      build.minecraft,
      build.forge ? "forge" : "vanilla",
      build.forge,
    );
    const staging = await fs.promises.mkdtemp(path.join(this.config.downloadsDir, ".modpack-"));
    let fileCount = 0;
    try {
      for (const [index, mod] of build.mods.entries()) {
        const archive = path.join(staging, `${index}.zip`);
        await this.downloadTo(mod.url, archive, "technic");
        fileCount += await this.imports.extractArchiveIntoInstance(instance.id, archive);
      }
    } catch (err) {
      await this.cleanupFailed(instance.id);
      throw err;
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
    this.installs.start(instance.id);
    return {
      instance,
      format: "technic",
      fileCount,
      pendingInstall: true,
      provider: "technic",
      projectId: pack.slug,
      versionId: pack.version,
      installStarted: true,
    };
  }

  private async importFtb(packId: string, versionId: string | undefined, opts: { name?: string }): Promise<ModpackInstallResult> {
    const pack = await fetchFtbPack(packId);
    const chosen = versionId
      ? pack.versions.find((entry) => entry.id === versionId)
      : [...pack.versions].sort((a, b) => Number(b.id) - Number(a.id))[0];
    if (!chosen) throw new ValidationError("找不到可导入的 FTB 整合包版本");
    const detail = await fetchFtbVersion(pack.id, chosen.id);
    const instance = await this.imports.createLegacyInstance(
      opts.name || pack.name,
      detail.minecraft,
      detail.loader,
      detail.loaderVersion,
    );
    const gameRoot = this.imports.gameDirectory(instance.id);
    const staging = await fs.promises.mkdtemp(path.join(this.config.downloadsDir, ".modpack-"));
    let fileCount = 0;
    try {
      for (const [index, file] of detail.files.entries()) {
        const staged = path.join(staging, `${index}-${path.basename(file.path)}`);
        await this.downloadTo(file.url, staged, "ftb", file.sha1, file.size);
        const dest = resolveInside(gameRoot, file.path);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        await fs.promises.copyFile(staged, dest);
        fileCount += 1;
      }
    } catch (err) {
      await this.cleanupFailed(instance.id);
      throw err;
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
    this.installs.start(instance.id);
    return {
      instance,
      format: "ftb",
      fileCount,
      pendingInstall: true,
      provider: "ftb",
      projectId: pack.id,
      versionId: chosen.id,
      installStarted: true,
    };
  }

  private async downloadTo(url: string, dest: string, provider: string, sha1?: string, size?: number): Promise<void> {
    await assertPublicHttpsUrl(url);
    const { outcome } = this.downloads.enqueue({
      urls: [url],
      dest,
      ...(sha1 ? { sha1 } : {}),
      ...(size && size > 0 ? { size } : {}),
      kind: "other",
      provider,
    });
    const result = await outcome;
    if (result.status !== "completed") {
      throw new DownloadError(`下载失败：${result.snapshot.error ?? "unknown error"}`);
    }
  }

  private async cleanupFailed(instanceId: string): Promise<void> {
    try {
      await this.imports.deleteInstance(instanceId);
    } catch {
      /* best effort */
    }
  }

  private async resolveProject(provider: MarketProviderId, id: string) {
    if (provider === "curseforge" && !/^\d+$/.test(id)) {
      const found = await this.market.findCurseForgeBySlug(id);
      if (!found) throw new ValidationError(`找不到 CurseForge 整合包：${id}`);
      return found;
    }
    return this.market.project(provider, id);
  }
}
