import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { HttpClient } from "../../infrastructure/http/http-client.js";
import { DownloadManager } from "../download/download-manager.js";
import { DownloadRequest } from "../download/types.js";
import { sha1File } from "../../utils/hash.js";
import { assertInside } from "../../utils/paths.js";
import { MirrorConfig, MirrorMode, urlCandidates } from "../../infrastructure/mirror/mirrors.js";
import type { SettingsService } from "../../services/settings-service.js";

const ASSET_BASES = [
  "https://resources.download.minecraft.net",
];

export interface AssetObject {
  hash: string;
  size: number;
}

export interface EnsureAssetsOptions {
  deepVerify?: boolean;
  onPlanned?: (requests: DownloadRequest[]) => void;
}

export interface AssetIndexContent {
  objects: Record<string, AssetObject>;
  virtual?: boolean;
  map_to_resources?: boolean;
}

/**
 * Owns everything under `assets/`:
 *   indexes/<id>.json          - asset index files
 *   objects/<h2>/<hash>        - content-addressed objects
 *   virtual/<legacy-id>/       - materialized legacy layouts
 *
 * Objects are only considered complete after existence + size (+ optional SHA1)
 * verification.
 */
export class AssetService {
  private readonly fallbackMirrorMode: MirrorMode;

  constructor(
    private readonly config: AppConfig,
    private readonly http: HttpClient,
    private readonly downloads: DownloadManager,
    private readonly logger: Logger,
    mirrorMode: MirrorMode = "auto",
    private readonly settings?: SettingsService,
  ) {
    this.fallbackMirrorMode = mirrorMode;
  }

  private async getMirrorConfig(): Promise<MirrorConfig> {
    if (this.settings) return this.settings.getMirrorConfig();
    return { mode: this.fallbackMirrorMode };
  }

  assetIndexPath(indexId: string): string {
    const safe = indexId.replace(/[^a-zA-Z0-9._-]/g, "_");
    return path.join(this.config.assetIndexesDir, `${safe}.json`);
  }

  objectPath(hash: string): string {
    return path.join(this.config.assetObjectsDir, hash.slice(0, 2), hash);
  }

  virtualDirFor(indexId: string): string {
    const safe = indexId.replace(/[^a-zA-Z0-9._-]/g, "_");
    return path.join(this.config.assetsDir, "virtual", safe);
  }

  /**
   * Downloads (or reuses) the asset index JSON and validates its SHA1+size
   * against the version metadata.
   */
  async ensureAssetIndex(
    indexMeta: { id: string; url: string; sha1: string; size: number },
  ): Promise<AssetIndexContent> {
    const indexPath = this.assetIndexPath(indexMeta.id);

    const existingValid = await this.isIndexFileValid(indexPath, indexMeta);
    if (!existingValid) {
      fs.mkdirSync(path.dirname(indexPath), { recursive: true });
      this.logger.debug({ indexId: indexMeta.id }, "downloading asset index");
      const mirror = await this.getMirrorConfig();
      const handle = this.downloads.enqueue({
        urls: urlCandidates(indexMeta.url, mirror),
        dest: indexPath,
        sha1: indexMeta.sha1,
        size: indexMeta.size,
        kind: "asset-index",
      });
      const result = await (handle.batchOutcome ?? handle.outcome);
      if (result.status !== "completed") {
        throw new Error(`Failed to download asset index ${indexMeta.id}: ${result.snapshot.error ?? "unknown"}`);
      }
    }

    const raw: unknown = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    if (
      typeof raw !== "object" ||
      raw === null ||
      !("objects" in raw) ||
      typeof (raw as { objects: unknown }).objects !== "object"
    ) {
      throw new Error(`Malformed asset index ${indexMeta.id}`);
    }
    return raw as AssetIndexContent;
  }

  private async isIndexFileValid(
    file: string,
    meta: { sha1: string; size: number },
  ): Promise<boolean> {
    try {
      const st = fs.statSync(file);
      if (st.size !== meta.size) return false;
      return (await sha1File(file)).toLowerCase() === meta.sha1.toLowerCase();
    } catch {
      return false;
    }
  }

  /** Checks which objects already exist and plans downloads for missing ones. */
  async plan(index: AssetIndexContent): Promise<{
    totalObjects: number;
    pendingDownloads: number;
    totalBytes: number;
    presentObjects: number;
    requests: DownloadRequest[];
  }> {
    const mirror = await this.getMirrorConfig();
    const requests: DownloadRequest[] = [];
    let presentObjects = 0;
    let totalBytes = 0;

    for (const [key, obj] of Object.entries(index.objects)) {
      totalBytes += obj.size;
      const dest = this.objectPath(obj.hash);
      assertInside(this.config.assetsDir, dest);
      let exists = false;
      try {
        const st = fs.statSync(dest);
        exists = st.isFile() && st.size === obj.size;
      } catch {
        exists = false;
      }
      if (exists) {
        presentObjects += 1;
        continue;
      }
      const canonical = ASSET_BASES.map((base) => `${base}/${obj.hash.slice(0, 2)}/${obj.hash}`);
      requests.push({
        urls: canonical.flatMap((u) => urlCandidates(u, mirror)),
        dest,
        size: obj.size,
        sha1: obj.hash,
        kind: "asset",
        context: { key },
      });
    }

    return {
      totalObjects: Object.keys(index.objects).length,
      pendingDownloads: requests.length,
      totalBytes,
      presentObjects,
      requests,
    };
  }

  /**
   * Ensures every object of an index is present and verified.
   * Emits aggregated progress on the download manager event bus.
   */
  async ensureAssets(
    index: AssetIndexContent,
    indexId: string,
    opts?: EnsureAssetsOptions,
  ): Promise<{ completed: number; failed: number; paused: number; cancelled?: number }> {
    // Optional full integrity pass (used by repair).
    if (opts?.deepVerify) {
      await this.deepVerifyAndPrune(index);
      return this.ensureAssets(index, indexId, { ...opts, deepVerify: false });
    }

    const planned = await this.plan(index);
    const running = this.downloads.enqueueAll(planned.requests);
    // Reported after enqueueing so a caller that already asked to stop can
    // pause or cancel the freshly created tasks.
    opts?.onPlanned?.(planned.requests);
    const batch = await running;

    if (batch.failed === 0 && batch.cancelled === 0 && batch.paused === 0 && this.needsVirtualLayout(index)) {
      await this.materializeVirtual(index, indexId);
    }

    if (batch.failed > 0) {
      this.logger.error({ failed: batch.failed }, "some assets failed to download");
    }
    if (batch.paused > 0) {
      this.logger.info(
        { paused: batch.paused, indexId },
        "some assets are paused by the user; install must wait for resume",
      );
    }

    return {
      completed: batch.completed,
      failed: batch.failed,
      paused: batch.paused,
      ...(batch.cancelled > 0 ? { cancelled: batch.cancelled } : {}),
    };
  }

  private needsVirtualLayout(index: AssetIndexContent): boolean {
    return index.virtual === true || index.map_to_resources === true;
  }

  /**
   * Legacy (< 1.6) resource layout: objects must also exist under
   * assets/virtual/<id>/ preserving their original keys.
   */
  async materializeVirtual(index: AssetIndexContent, indexId: string): Promise<void> {
    const virtualDir = this.virtualDirFor(indexId);
    assertInside(this.config.assetsDir, virtualDir);
    fs.mkdirSync(virtualDir, { recursive: true });

    let linked = 0;
    let copied = 0;
    let skipped = 0;
    for (const [key, obj] of Object.entries(index.objects)) {
      const source = this.objectPath(obj.hash);
      const target = path.join(virtualDir, key);
      assertInside(virtualDir, target);
      try {
        const st = fs.statSync(target);
        if (st.isFile() && st.size === obj.size) {
          // A hard link to the verified object store is guaranteed current.
          try {
            const src = fs.statSync(source);
            if (src.dev === st.dev && src.ino === st.ino) {
              skipped += 1;
              continue;
            }
          } catch {
            /* source missing: re-materialize below */
          }
          // Stale copy or stale link (e.g. object re-downloaded after repair):
          // replace it so the virtual layout always mirrors the object store.
          fs.rmSync(target, { force: true });
        } else if (st.isFile()) {
          fs.rmSync(target, { force: true });
        }
      } catch {
        /* target missing: materialize below */
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      try {
        try {
          // Hard links share the object's disk blocks: legacy layouts cost no
          // extra space and materialize instantly.
          fs.linkSync(source, target);
          linked += 1;
        } catch {
          // Cross-device or a filesystem without hard links: fall back to copy.
          fs.copyFileSync(source, target);
          copied += 1;
        }
      } catch (err) {
        this.logger.warn({ err, key }, "virtual asset materialization failed");
      }
    }
    this.logger.info({ indexId, linked, copied, skipped }, "materialized legacy asset layout");
  }

  /** Full SHA1 audit of every object; deletes corrupt entries so they redownload. */
  async deepVerifyAndPrune(index: AssetIndexContent): Promise<number> {
    // Deduplicate by hash (several keys can share one object) and verify with
    // bounded concurrency: hashing is I/O-bound, so a small pool overlaps reads
    // without flooding the disk or the libuv thread pool.
    const byHash = new Map<string, AssetObject>();
    for (const obj of Object.values(index.objects)) byHash.set(obj.hash, obj);
    const objects = [...byHash.values()];
    let removed = 0;
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < objects.length) {
        const obj = objects[cursor++];
        if (!obj) break;
        const file = this.objectPath(obj.hash);
        try {
          const st = fs.statSync(file);
          if (st.size !== obj.size || (await sha1File(file)) !== obj.hash.toLowerCase()) {
            fs.rmSync(file, { force: true });
            removed += 1;
          }
        } catch {
          /* missing -> will be downloaded later */
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(8, objects.length) }, () => worker()),
    );
    return removed;
  }
}
