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

export interface ModpackInstallResult extends ImportResult {
  provider: MarketProviderId;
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
    if (!fileName.toLowerCase().endsWith(".mrpack")) {
      throw new ValidationError(`Modpack file '${fileName}' is not an .mrpack archive`);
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
}
