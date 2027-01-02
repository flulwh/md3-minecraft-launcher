import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "../config/env.js";
import { Logger } from "../config/logger.js";
import { HttpClient } from "../infrastructure/http/http-client.js";
import { EventBus, Events, DownloadProgressData } from "../websocket/events.js";
import { DownloadManager, TaskOutcome } from "../core/download/download-manager.js";
import { DownloadRequest, DownloadTaskSnapshot } from "../core/download/types.js";
import { ResolvedLibrary, ResolvedNativeLibrary, ResolvedVersion } from "../core/version/types.js";
import { AssetService, AssetIndexContent, EnsureAssetsOptions } from "../core/assets/asset-service.js";
import { LibraryResolver } from "../core/libraries/library-resolver.js";
import { currentRuntime } from "../utils/runtime-env.js";
import { prepareNatives } from "../core/natives/native-extractor.js";
import { withNeoForgeMirror } from "../core/loaders/installer-adapters.js";
import { urlCandidates, clientJarMirrorUrls, MirrorConfig, MirrorMode } from "../infrastructure/mirror/mirrors.js";
import { assertInside } from "../utils/paths.js";
import type { SettingsService } from "./settings-service.js";
import { AppError } from "../errors/index.js";

export interface ProvisionResult {
  clientJar: string;
  classpathLibraries: ResolvedLibrary[];
  nativeLibraries: ResolvedNativeLibrary[];
  nativesDir: string;
  assetIndex: AssetIndexContent | null;
  downloaded: number;
  failed: number;
  /** Asset objects the user paused mid-download; install must wait for resume. */
  paused: number;
}

export class DownloadPausedError extends AppError {
  constructor(public readonly paused: number) {
    super(
      "DOWNLOAD_FAILED",
      `下载已暂停：${paused} 个文件等待恢复`,
      409,
      { paused },
    );
    this.name = "DownloadPausedError";
  }
}

/**
 * Orchestrates all file provisioning for a resolved version:
 *   version JSON -> client jar -> libraries -> natives extraction -> assets.
 *
 * Everything is idempotent: present+valid files are never re-downloaded,
 * which also makes this the engine behind repair.
 */
export class DownloadService {
  private readonly fallbackMirrorMode: MirrorMode;

  constructor(
    private readonly config: AppConfig,
    private readonly downloads: DownloadManager,
    private readonly assets: AssetService,
    private readonly bus: EventBus,
    private readonly logger: Logger,
    private readonly http: HttpClient,
    mirrorMode: MirrorMode = "auto",
    private readonly settings?: SettingsService,
  ) {
    this.fallbackMirrorMode = mirrorMode;
  }

  private async getMirrorConfig(): Promise<MirrorConfig> {
    if (this.settings) return this.settings.getMirrorConfig();
    return { mode: this.fallbackMirrorMode };
  }

  /** Shared library/asset store location (used by instance repair too). */
  clientJarPath(resolved: ResolvedVersion): string {
    const safeId = resolved.jarId.replace(/[^a-zA-Z0-9._-]/g, "_");
    return path.join(this.config.versionsDir, safeId, `${safeId}.jar`);
  }

  /**
   * authlib-injector agent used for Yggdrasil (external) login. It rewrites
   * the game's authentication endpoints so the player name shows up in the
   * main menu and skins are fetched from the external auth server (LittleSkin).
   */
  authlibInjectorJar(): string {
    return path.join(this.config.librariesDir, "authlib-injector", "authlib-injector.jar");
  }

  /** Idempotent download of the latest authlib-injector release. */
  async ensureAuthlibInjector(): Promise<string> {
    const dest = this.authlibInjectorJar();
    if (fs.existsSync(dest)) return dest;
    // Resolve the current release URL from the official download API, then
    // download the artifact through the download pipeline (mirror friendly).
    const latest = await this.http.getJson<{ download_url?: string }>(
      "https://authlib-injector.yushi.moe/artifact/latest.json",
    );
    if (!latest.download_url) {
      throw new Error("authlib-injector: latest.json did not provide download_url");
    }
    const paused = await this.runBatch([
      {
        urls: [latest.download_url],
        dest,
        kind: "other",
        context: { name: "authlib-injector" },
      },
    ]);
    if (paused > 0) throw new DownloadPausedError(paused);
    if (!fs.existsSync(dest)) {
      throw new Error(`authlib-injector download did not produce ${dest}`);
    }
    return dest;
  }

  /**
   * Ensures the game client jar is present.
   *
   * @param mirrorVersionId the canonical Minecraft version id used for the
   *   BMCLAPI `/version/<id>/client` endpoint. For loader instances (Forge /
   *   NeoForge) this is the underlying vanilla version (`instance.minecraftVersion`)
   *   because their client jar IS the vanilla game body; leaving it undefined
   *   falls back to `resolved.id`.
   */
  private async ensureClientJarResult(
    resolved: ResolvedVersion,
    opts?: { mirrorVersionId?: string },
  ): Promise<{ path: string; paused: number }> {
    const artifact = resolved.downloads.client;
    const dest = this.clientJarPath(resolved);
    const mirrorId = opts?.mirrorVersionId ?? resolved.id;

    if (!artifact) {
      // Inheritance-based loader whose version json has no own downloads block:
      // its client jar is the underlying vanilla game body, so fetch it via the
      // mirror's /version/<id>/client endpoint.
      if (mirrorId) {
        const mirror = await this.getMirrorConfig();
        const paused = await this.runBatch([
          {
            urls: clientJarMirrorUrls(mirrorId, mirror),
            dest,
            kind: "client",
            context: { version: resolved.id },
          },
        ]);
        return { path: dest, paused };
      }
      if (fs.existsSync(dest)) return { path: dest, paused: 0 };
      throw new Error(`Version '${resolved.id}' provides no client download metadata`);
    }

    const mirror = await this.getMirrorConfig();
    // The rest of the manifest lives on Mojang (piston-data has no generic mirror
    // rule), but the client jar itself is served domestically by BMCLAPI as
    // /version/<id>/client. Give it priority in mirror mode so loader instances
    // (Forge etc.) also download the game body fast right after creation.
    const official = urlCandidates(artifact.url, mirror);
    const mirrored = clientJarMirrorUrls(mirrorId, mirror);
    const urls =
      mirror.mode === "bmclapi" || mirror.mode === "custom" ? [...mirrored, ...official] : [...official, ...mirrored];
    const paused = await this.runBatch([
      {
        urls,
        dest,
        sha1: artifact.sha1,
        size: artifact.size,
        kind: "client",
        context: { version: resolved.id },
      },
    ]);

    return { path: dest, paused };
  }

  async ensureClientJar(
    resolved: ResolvedVersion,
    opts?: { mirrorVersionId?: string },
  ): Promise<string> {
    const result = await this.ensureClientJarResult(resolved, opts);
    if (result.paused > 0) throw new DownloadPausedError(result.paused);
    if (!fs.existsSync(result.path)) {
      throw new Error(`Client jar download did not produce ${result.path}`);
    }
    return result.path;
  }

  async ensureLibraries(libraries: ResolvedLibrary[]): Promise<number> {
    const mirror = await this.getMirrorConfig();
    const requests: DownloadRequest[] = libraries
      .filter((lib) => lib.artifact.urls.length > 0)
      .map((lib) => ({
        urls: withNeoForgeMirror(lib.artifact.urls.flatMap((u) => urlCandidates(u, mirror))),
        dest: lib.artifact.file,
        ...(lib.artifact.sha1 !== undefined ? { sha1: lib.artifact.sha1 } : {}),
        ...(lib.artifact.size !== undefined ? { size: lib.artifact.size } : {}),
        kind: "library" as const,
        context: { name: lib.name },
      }));
    return this.runBatch(requests);
  }

  async ensureNativeJars(natives: ResolvedNativeLibrary[]): Promise<number> {
    const mirror = await this.getMirrorConfig();
    const requests: DownloadRequest[] = natives.map((n) => ({
      urls: n.artifact.urls.flatMap((u) => urlCandidates(u, mirror)),
      dest: n.artifact.file,
      ...(n.artifact.sha1 !== undefined ? { sha1: n.artifact.sha1 } : {}),
      ...(n.artifact.size !== undefined ? { size: n.artifact.size } : {}),
      kind: "native" as const,
      context: { name: n.name },
    }));
    return this.runBatch(requests);
  }

  async extractNatives(
    nativeLibs: ResolvedNativeLibrary[],
    nativesDir: string,
  ): Promise<void> {
    assertInside(this.config.instancesDir, nativesDir);
    await prepareNatives(nativeLibs, nativesDir, async () => {
      /* jars already ensured by ensureNativeJars */
    });
    this.logger.debug({ count: nativeLibs.length, nativesDir }, "natives extracted");
  }

  async ensureAssetIndex(resolved: ResolvedVersion): Promise<AssetIndexContent> {
    if (!resolved.assetIndex) {
      // pre-1.6 versions have no asset index at all
      return { objects: {}, virtual: true };
    }
    return this.assets.ensureAssetIndex({
      id: resolved.assetIndex.id,
      url: resolved.assetIndex.url,
      sha1: resolved.assetIndex.sha1,
      size: resolved.assetIndex.size,
    });
  }

  async ensureAssets(
    index: AssetIndexContent,
    indexId: string,
    opts?: EnsureAssetsOptions,
  ): Promise<{ completed: number; failed: number; paused: number; cancelled?: number }> {
    return this.assets.ensureAssets(index, indexId, opts);
  }

  /** Full provisioning pipeline used by launch + repair. */
  async provision(
    resolved: ResolvedVersion,
    opts: {
      nativesDir: string;
      deepVerifyAssets?: boolean;
      mirrorVersionId?: string;
      onAssetsPlanned?: (requests: DownloadRequest[]) => void;
      shouldStop?: () => boolean;
    },
  ): Promise<ProvisionResult> {
    const resolver = new LibraryResolver(this.config);
    const resolution = resolver.resolve(resolved.libraries, currentRuntime());
    const pausedResult = (clientJar: string, paused: number): ProvisionResult => ({
      clientJar,
      classpathLibraries: resolution.classpath,
      nativeLibraries: resolution.natives,
      nativesDir: opts.nativesDir,
      assetIndex: null,
      downloaded: 0,
      failed: 0,
      paused,
    });
    const client = await this.ensureClientJarResult(resolved, {
      mirrorVersionId: opts.mirrorVersionId ?? resolved.id,
    });
    if (client.paused > 0 || opts.shouldStop?.()) return pausedResult(client.path, client.paused);

    const libraryPaused = await this.ensureLibraries(resolution.classpath);
    if (libraryPaused > 0 || opts.shouldStop?.()) return pausedResult(client.path, libraryPaused);
    const nativePaused = await this.ensureNativeJars(resolution.natives);
    if (nativePaused > 0 || opts.shouldStop?.()) return pausedResult(client.path, nativePaused);
    await this.extractNatives(resolution.natives, opts.nativesDir);

    const assetIndex = await this.ensureAssetIndex(resolved);
    if (opts.shouldStop?.()) return pausedResult(client.path, 0);
    const indexId = resolved.assetIndex?.id ?? "legacy";
    const assetStats: { completed: number; failed: number; paused: number; cancelled?: number } =
      Object.keys(assetIndex.objects).length > 0
        ? await this.ensureAssets(assetIndex, indexId, {
            ...(opts.deepVerifyAssets === true ? { deepVerify: true } : {}),
            ...(opts.onAssetsPlanned ? { onPlanned: opts.onAssetsPlanned } : {}),
          })
        : { completed: 0, failed: 0, paused: 0 };

    return {
      clientJar: client.path,
      classpathLibraries: resolution.classpath,
      nativeLibraries: resolution.natives,
      nativesDir: opts.nativesDir,
      assetIndex,
      downloaded: assetStats.completed,
      failed: assetStats.failed + (assetStats.cancelled ?? 0),
      paused: assetStats.paused,
    };
  }

  stats() {
    return this.downloads.stats();
  }

  listTasks() {
    return this.downloads.list();
  }

  cancelTask(taskId: string): boolean {
    return this.downloads.cancel(taskId);
  }

  pauseTask(taskId: string): boolean {
    return this.downloads.pause(taskId);
  }

  resumeTask(taskId: string): boolean {
    return this.downloads.resume(taskId);
  }

  /**
   * Enqueues a batch and awaits it. Failures throw BatchDownloadError (with the
   * full list); a user-paused task is NOT a failure — it is reported via the
   * returned count so the install manager can hold the install in PAUSED.
   */
  private async runBatch(requests: DownloadRequest[]): Promise<number> {
    if (requests.length === 0) return 0;
    const outcomes = requests.map((r) => {
      const handle = this.downloads.enqueue(r);
      return handle.batchOutcome ?? handle.outcome;
    });
    const results = await Promise.all(outcomes);
    const failures = results.filter((r: TaskOutcome) => r.status === "failed");
    const paused = results.filter((r: TaskOutcome) => r.status === "paused").length;
    if (failures.length > 0) {
      throw new BatchDownloadError(failures.map((r) => ({
        dest: r.snapshot.dest,
        error: r.snapshot.error ?? r.status,
      })));
    }
    return paused;
  }
}

/** Aggregates multiple download failures so install/launch error messages
 *  list every failed file instead of only the first one (#6). */
export class BatchDownloadError extends Error {
  readonly failures: Array<{ dest: string; error: string }>;
  constructor(failures: Array<{ dest: string; error: string }>) {
    const lines = failures
      .map((f) => `  • ${f.dest}: ${f.error}`)
      .join("\n");
    super(`${failures.length} download(s) failed:\n${lines}`);
    this.name = "BatchDownloadError";
    this.failures = failures;
  }
}

/** Bridges raw download-manager events onto the unified event bus. */
export function wireDownloadEvents(manager: DownloadManager, bus: EventBus): void {
  // Completing thousands of tiny asset files in a burst would otherwise flood
  // every WS client (and the renderer) with one frame per file. Coalesce
  // completions into a single batched frame at most every COMPLETION_FLUSH_MS.
  const COMPLETION_FLUSH_MS = 300;
  let completed: Array<{ taskId: string; kind: string; dest: string }> = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const flushCompletions = (): void => {
    flushTimer = null;
    if (completed.length === 0) return;
    const batch = completed;
    completed = [];
    bus.publish(Events.DOWNLOAD_COMPLETED, { tasks: batch });
  };

  // Progress frames stream in once per task every ~250ms; with several tasks
  // downloading at once that would still fan out dozens of WS frames per second.
  // Coalesce them into one batched frame at most every PROGRESS_FLUSH_MS.
  const PROGRESS_FLUSH_MS = 250;
  const progresses = new Map<string, DownloadProgressData>();
  let progressTimer: ReturnType<typeof setTimeout> | null = null;
  const flushProgresses = (): void => {
    progressTimer = null;
    if (progresses.size === 0) return;
    const batch = [...progresses.values()];
    progresses.clear();
    bus.publish(Events.DOWNLOAD_PROGRESS, { tasks: batch });
  };

  manager.events.on("progress", (snap: DownloadTaskSnapshot) => {
    if (snap.progressPct >= 100) return;
    const data: DownloadProgressData = {
      taskId: snap.taskId,
      kind: snap.kind,
      progressPct: snap.progressPct,
      receivedBytes: snap.receivedBytes,
      totalBytes: snap.totalBytes,
      speedBps: Math.round(snap.speedBps),
      etaSec: snap.etaSec,
    };
    progresses.set(snap.taskId, data);
    if (!progressTimer) {
      progressTimer = setTimeout(flushProgresses, PROGRESS_FLUSH_MS);
      progressTimer.unref?.();
    }
  });
  manager.events.on("task-completed", (snap: DownloadTaskSnapshot) => {
    progresses.delete(snap.taskId);
    completed.push({ taskId: snap.taskId, kind: snap.kind, dest: snap.dest });
    if (!flushTimer) {
      flushTimer = setTimeout(flushCompletions, COMPLETION_FLUSH_MS);
      flushTimer.unref?.();
    }
  });
  manager.events.on("task-failed", (snap: DownloadTaskSnapshot) => {
    progresses.delete(snap.taskId);
    bus.publish(Events.DOWNLOAD_FAILED, { taskId: snap.taskId, error: snap.error ?? "unknown" });
  });
  const publishState = (snap: DownloadTaskSnapshot): void => {
    progresses.delete(snap.taskId);
    bus.publish(Events.DOWNLOAD_STATE, { taskId: snap.taskId, status: snap.status });
  };
  manager.events.on("task-paused", publishState);
  manager.events.on("task-cancelled", publishState);
}
