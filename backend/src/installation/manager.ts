import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "../config/env.js";
import { Logger } from "../config/logger.js";
import { EventBus, Events } from "../websocket/events.js";
import { DownloadManager } from "../core/download/download-manager.js";
import { VersionService } from "../services/version-service.js";
import { DownloadService } from "../services/download-service.js";
import { AssetService } from "../core/assets/asset-service.js";
import { InstanceService } from "../services/instance-service.js";
import { LoaderRegistry } from "../core/loaders/loader-registry.js";
import { AutoDependencyService } from "../core/content/auto-dependency.js";
import { isBinaryPatchLoader, missingLoaderArtifacts, requiredLoaderArtifacts } from "../core/loaders/loader-artifacts.js";
import type { DownloadRequest } from "../core/download/types.js";
import { LibraryResolver }
 from "../core/libraries/library-resolver.js";
import { currentRuntime } from "../utils/runtime-env.js";
import { AppError, IntegrityVerificationError } from "../errors/index.js";
import { InstallationPlanBuilder, resolveInstallVersionId } from "./plan.js";
import { InstallationPlan } from "./types.js";
import {
  InstallPhase,
  InstallControl,
  InstanceStatus,
  transition,
  instanceStatusForPhase,
} from "./state.js";

/** Live snapshot pushed to the front-end (design doc §35–§37). */
export interface InstallationSnapshot {
  instanceId: string;
  phase: InstallPhase;
  instanceStatus: InstanceStatus;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSec: number | null;
  tasksDone: number;
  tasksTotal: number;
  error?: string;
  /** human-readable current sub-stage (e.g. loader build), so "stuck" isn't misread as dead */
  message?: string;
  updatedAt: number;
}

/** Machine-readable reason a pause/resume/cancel request did not apply. */
export type InstallControlFailureReason =
  | "NO_SESSION"
  | "NOT_PAUSED"
  | "CANCELLING"
  | "INVALID_STATE";

/** Outcome of a pause/resume/cancel request against an install session. */
export interface InstallControlResult {
  /** True when the session is now (or already was) in the requested control state. */
  applied: boolean;
  /** True when the request was a no-op because the requested state was already in effect. */
  idempotent?: boolean;
  /** Session phase when the request was handled (absent when no session exists). */
  phase?: InstallPhase;
  /** Failure reason when `applied` is false. */
  reason?: InstallControlFailureReason;
  message?: string;
}

interface Session {
  instanceId: string;
  phase: InstallPhase;
  control: InstallControl;
  /** destination path -> expected bytes for files this install still needs */
  pending: Map<string, number>;
  completedBytes: number;
  /** Individual asset objects behind the plan's aggregate ASSET entry. */
  assetFiles?: Map<string, number>;

  plan?: InstallationPlan;
  /** failure message carried by the terminal FAILED snapshot and persisted as lastError */
  error?: string;
  /** latest human-readable sub-stage description for the live snapshot */
  stage?: string;
  /** heartbeat used to keep the UI "alive" during phases with no byte progress */
  heartbeat?: ReturnType<typeof setInterval>;
  /** True while a resume request has started run() but no phase transition happened yet. */
  resuming?: boolean;
  /** True for the very first run; resume preserves pending/completedBytes. */
  firstRun: boolean;
  /** Whether the loader build already completed in this session (prevents rebuild on resume). */
  loaderBuilt: boolean;
  /**
   * Cumulative download progress of the loader build (installer jar, vanilla
   * client jar, maven jars). Only meaningful before the install plan exists
   * (PREPARING phase) — `downloaded`/`total` mirror the adapter's own bytes so
   * the UI can render a live determinate progress bar instead of 0 B / 0 B.
   */
  loaderBytes?: {
    /** bytes fully completed before the currently-downloading file */
    base: number;
    /** content-length of the file currently being downloaded (0 = unknown) */
    lastFileTotal: number;
    /** derived cumulative downloaded bytes (base + current file's bytes) */
    downloaded: number;
    /** derived cumulative expected bytes (base + current file's total) */
    total: number;
    /** rolling download speed (bytes/sec) derived from progress samples */
    speedBps: number;
    lastSampleBytes: number;
    lastSampleAt: number;
  };
  trackerOff: () => void;
}

const PROGRESS_FLUSH_MS = 250;

const TERMINAL_PHASES: ReadonlySet<InstallPhase> = new Set(["READY", "FAILED", "CANCELLED"]);

/**
 * Per-instance install orchestrator built on the state machine (§3). Reuses the
 * existing idempotent provisioning/download/loader pipeline while wrapping it in
 * explicit phases, progress events and pause/resume/cancel control.
 */
export class InstallationManager {
  private readonly sessions = new Map<string, Session>();
  private readonly plans: InstallationPlanBuilder;

  constructor(
    private readonly config: AppConfig,
    private readonly versions: VersionService,
    private readonly downloads: DownloadService,
    private readonly assets: AssetService,
    private readonly loaders: LoaderRegistry,
    private readonly instances: InstanceService,
    private readonly autoDeps: AutoDependencyService,
    private readonly downloadManager: DownloadManager,
    private readonly bus: EventBus,
    private readonly logger: Logger,
  ) {
    this.plans = new InstallationPlanBuilder(
      config,
      versions,
      downloads,
      assets,
      loaders,
      logger.child({ module: "install-plan" }),
    );
  }

  /** Whether the given instance has a live (non-terminal, non-paused) install. */
  isInstalling(instanceId: string): boolean {
    const s = this.sessions.get(instanceId);
    return s !== undefined && !["READY", "FAILED", "CANCELLED", "PAUSED"].includes(s.phase);
  }

  /** Returns true when a session exists (even if paused) — used to block delete. */
  hasSession(instanceId: string): boolean {
    return this.sessions.has(instanceId);
  }

  snapshot(instanceId: string): InstallationSnapshot | null {
    const s = this.sessions.get(instanceId);
    if (!s) return null;
    return this.toSnapshot(instanceId, s);
  }

  /**
   * Snapshots for every live (non-terminal) install session. Used by clients to
   * re-sync after a WebSocket reconnect — terminal events that were published
   * while offline are never replayed, so without this the UI could keep a stale
   * "正在安装的实例" row after an install finishes.
   */
  activeSnapshots(): InstallationSnapshot[] {
    const out: InstallationSnapshot[] = [];
    for (const [id, s] of this.sessions) {
      if (!["READY", "FAILED", "CANCELLED"].includes(s.phase)) {
        out.push(this.toSnapshot(id, s));
      }
    }
    return out;
  }

  /**
   * Repairs instance rows left in a transient lifecycle status by a backend
   * crash/restart during an install. Sessions are in-memory only, so at
   * startup a persisted INSTALLING/UPDATING/UNINSTALLING row has no live
   * owner; without this the UI would show "安装中" forever even though the
   * game files exist (and may already be launchable).
   *
   * A complete game directory is restored to READY; anything incomplete is
   * returned to CREATED so the user can start the (cache-assisted) install
   * again. Returns the number of rows repaired.
   */
  async reconcileInterruptedInstalls(): Promise<number> {
    const transient = new Set<string>(["INSTALLING", "UPDATING", "UNINSTALLING"]);
    let repaired = 0;
    for (const instance of await this.instances.list()) {
      if (!transient.has(instance.status) || this.sessions.has(instance.id)) continue;
      let complete = false;
      try {
        complete = (await this.verifyInstallation(instance)).length === 0;
        if (complete && isBinaryPatchLoader(instance.loader)) {
          complete = false;
          await this.verifyLoaderArtifacts(instance);
          complete = true;
        }

      } catch (err) {
        this.logger.warn({ instanceId: instance.id, err }, "could not verify interrupted installation");
      }
      try {
        if (complete) {
          await this.instances.setStatus(instance.id, "READY", {
            installedAt: new Date(),
            lastError: null,
          });
          this.logger.info({ instanceId: instance.id, previousStatus: instance.status }, "interrupted install reconciled as READY");
        } else {
          await this.instances.setStatus(instance.id, "CREATED", {
            installedAt: null,
            lastError: null,
          });
          this.logger.warn({ instanceId: instance.id, previousStatus: instance.status }, "interrupted install reconciled as CREATED");
        }
        repaired += 1;
      } catch (err) {
        this.logger.error({ instanceId: instance.id, err }, "failed to reconcile interrupted installation");
      }
    }
    return repaired;
  }

  /** Builds a plan for a potential install (no bytes are fetched). */
  plan(instance: {
    id: string;
    minecraftVersion: string;
    loader: string;
    loaderVersion: string | null;
  }): Promise<InstallationPlan> {
    return this.plans.build(instance);
  }

  /**
   * Starts a background install for an instance. Optionally accepts a plan that
   * was negotiated by the UI so the plotted download size is the one confirmed.
   */
  start(instanceId: string, opts?: { plan?: InstallationPlan }): void {
    if (this.sessions.has(instanceId)) {
      throw new AppError(
        "INSTALL_IN_PROGRESS",
        `Instance '${instanceId}' is already being installed`,
        409,
      );
    }
    const onProgress = this.onDownloadProgress(instanceId);
    const onCompleted = this.onTaskCompleted(instanceId);
    this.downloadManager.events.on("progress", onProgress);
    this.downloadManager.events.on("task-completed", onCompleted);
    const trackerOff = () => {
      if (session.heartbeat) clearInterval(session.heartbeat);
      this.downloadManager.events.off("progress", onProgress);
      this.downloadManager.events.off("task-completed", onCompleted);
    };
    const session: Session = {
      instanceId,
      phase: "CREATED",
      control: "run",
      pending: new Map(),
      completedBytes: 0,
      firstRun: true,
      loaderBuilt: false,
      ...(opts?.plan !== undefined ? { plan: opts.plan } : {}),
      trackerOff,
    };
    this.sessions.set(instanceId, session);
    // drain loops run to completion in the background; failures surface via events
    void this.run(instanceId, session).catch((err) => {
      this.logger.error({ instanceId, err }, "install run crashed");
      this.fail(instanceId, session, err);
    });
  }

  /**
   * Requests a pause. Takes effect at the next safe boundary; an active download
   * is suspended immediately so .part data is preserved.
   *
   * Returns `applied: false` when there is no live session or the session cannot
   * be paused, so callers never report a fake success. Pausing an already-paused
   * (or already pause-requested) session is an idempotent success.
   */
  pause(instanceId: string): InstallControlResult {
    const s = this.sessions.get(instanceId);
    if (!s) {
      return {
        applied: false,
        reason: "NO_SESSION",
        message: `Instance '${instanceId}' has no live install session`,
      };
    }
    if (TERMINAL_PHASES.has(s.phase)) {
      return {
        applied: false,
        phase: s.phase,
        reason: "INVALID_STATE",
        message: `Install for instance '${instanceId}' has already finished (${s.phase})`,
      };
    }
    if (s.control === "cancel" || s.phase === "CANCELLING") {
      return {
        applied: false,
        phase: s.phase,
        reason: "CANCELLING",
        message: `Install for instance '${instanceId}' is already being cancelled`,
      };
    }
    if (s.phase === "FINALIZING") {
      return {
        applied: false,
        phase: s.phase,
        reason: "INVALID_STATE",
        message: `Install for instance '${instanceId}' is finalizing and can no longer be paused`,
      };
    }
    const idempotent = s.phase === "PAUSED" || s.control === "pause";
    s.control = "pause";
    // Suspend in-flight/queued work of this install so .part data is preserved.
    for (const t of this.downloadManager.list()) {
      if (this.owns(s, t.dest) && (t.status === "pending" || t.status === "downloading")) {

        this.downloadManager.pause(t.taskId);
      }
    }
    return idempotent
      ? { applied: true, idempotent: true, phase: s.phase }
      : { applied: true, phase: s.phase };
  }

  /** Resumes a paused install from its saved .part data. */
  resume(instanceId: string): InstallControlResult {
    const s = this.sessions.get(instanceId);
    if (!s) {
      return {
        applied: false,
        reason: "NO_SESSION",
        message: `Instance '${instanceId}' has no live install session`,
      };
    }
    if (s.control === "cancel" || s.phase === "CANCELLING") {
      return {
        applied: false,
        phase: s.phase,
        reason: "CANCELLING",
        message: `Install for instance '${instanceId}' is being cancelled`,
      };
    }
    if (s.resuming === true) {
      return { applied: true, idempotent: true, phase: s.phase };
    }
    if (s.phase !== "PAUSED") {
      return {
        applied: false,
        phase: s.phase,
        reason: "NOT_PAUSED",
        message: `Install for instance '${instanceId}' is not paused (current phase: ${s.phase})`,
      };
    }
    // Mark the resume synchronously: run() only leaves PAUSED after an async
    // instances.get() round-trip, so a second resume in that window must not
    // start a second concurrent run loop.
    s.resuming = true;
    s.control = "run";
    for (const t of this.downloadManager.list()) {
      if (this.owns(s, t.dest) && t.status === "paused") {

        this.downloadManager.resume(t.taskId);
      }
    }
    void this.run(instanceId, s).catch((err) => {
      this.logger.error({ instanceId, err }, "install resume crashed");
      this.fail(instanceId, s, err);
    });
    return { applied: true, phase: s.phase };
  }

  /** Cancels the install. Already-downloaded cache is intentionally kept. */
  cancel(instanceId: string): InstallControlResult {
    const s = this.sessions.get(instanceId);
    if (!s) {
      return {
        applied: false,
        reason: "NO_SESSION",
        message: `Instance '${instanceId}' has no live install session`,
      };
    }
    if (s.phase === "CANCELLED") {
      return { applied: true, idempotent: true, phase: s.phase };
    }
    if (TERMINAL_PHASES.has(s.phase)) {
      return {
        applied: false,
        phase: s.phase,
        reason: "INVALID_STATE",
        message: `Install for instance '${instanceId}' has already finished (${s.phase})`,
      };
    }
    if (s.control === "cancel") {
      return { applied: true, idempotent: true, phase: s.phase };
    }
    s.control = "cancel";
    for (const t of this.downloadManager.list()) {
      if (this.owns(s, t.dest) && ["pending", "downloading", "paused"].includes(t.status)) {

        this.downloadManager.cancel(t.taskId);
      }
    }
    // Reflect the request immediately even though the run loop may still be busy
    // in a long PREPARING/loader build; the race in run() will end it at CANCELLED.
    if (s.heartbeat) clearInterval(s.heartbeat);
    delete s.heartbeat;
    if (s.phase === "PAUSED" && s.resuming !== true) {
      // A paused session has no active run loop to observe the control flag, so
      // finish the cancellation right away instead of leaving it stuck PAUSED.
      this.setPhase(instanceId, s, instanceId, "CANCELLED");
      return { applied: true, phase: s.phase };
    }
    s.stage = "正在取消…";
    this.publish(instanceId, s);
    return { applied: true, phase: s.phase };
  }

  // ---------------------------------------------------------------------------
  // lifecycle
  // ---------------------------------------------------------------------------

  private async run(instanceId: string, s: Session): Promise<void> {
    const instance = await this.instances.get(instanceId);

    this.setPhase(instanceId, s, instance.id, "ANALYZING");
    s.resuming = false;

    // PREPARING: build the loader FIRST. A loader whose version metadata is not
    // local yet (e.g. a fresh Forge install) MUST be materialized before we can
    // resolve its version id / plan its libraries — plan generation and version
    // resolution depend on the loader-generated version JSON (install_profiles).
    // Re-runs/resumes skip this via s.loaderBuilt.
    if (instance.loader !== "vanilla" && instance.loaderVersion && !s.loaderBuilt) {
      const adapter = this.loaders.get(instance.loader);
      if (adapter) {
        this.setPhase(instanceId, s, instance.id, "PREPARING");
        const loaderVersion = instance.loaderVersion;
        const startedAt = Date.now();
        s.loaderBytes = {
          base: 0,
          lastFileTotal: 0,
          downloaded: 0,
          total: 0,
          speedBps: 0,
          lastSampleBytes: 0,
          lastSampleAt: startedAt,
        };
        this.setStage(s, `构建加载器（下载并二进制补丁）… 已用时 0s`);
        s.heartbeat = setInterval(() => {
          this.setStage(s, `构建加载器（下载并二进制补丁）… 已用时 ${Math.round((Date.now() - startedAt) / 1000)}s`);
        }, 1000);
    s.heartbeat.unref?.();
        s.heartbeat.unref?.();
        const onProgress = this.onLoaderProgress(instanceId);
        let cancelled: boolean;
        try {
          cancelled = await this.runLoaderBuildWithCancel(s, () =>
            adapter.install(instance.minecraftVersion, loaderVersion, onProgress),
          );
        } finally {
          if (s.heartbeat) clearInterval(s.heartbeat);
          delete s.heartbeat;
        }
        if (cancelled) {
          // Leave the (idempotent, global-cache) loader build to finish detached;
          // stop the install now so the UI+DB turn CANCELLED instead of waiting
          // minutes on a build that may also be hung.
          this.setStage(s, "正在取消…");
        } else {
          s.loaderBuilt = true;
        }
      }
    }
    if (!(await this.yieldIfStop(instanceId, s))) return;

    const versionId = await resolveInstallVersionId(this.loaders, this.versions, instance);
    if (!(await this.yieldIfStop(instanceId, s))) return;

    this.setPhase(instanceId, s, instance.id, "PLANNING");
    if (s.firstRun) {
      const plan = s.plan ?? (await this.plans.build(instance));
      s.plan = plan;
      s.pending = new Map(
        plan.tasks
          .filter((t) => !t.cached && t.kind !== "LOADER")
          .map((t) => [t.path, t.size]),
      );
      s.completedBytes = 0;
      // The install plan now governs byte accounting; drop loader-build progress.
      delete s.loaderBytes;
    }
    if (!(await this.yieldIfStop(instanceId, s))) return;
    s.firstRun = false;

    this.publish(instanceId, s);
    const resolved = await this.versions.resolve(versionId);

    // DOWNLOADING: client jar + libraries + natives + assets + extraction.
    this.setPhase(instanceId, s, instance.id, "DOWNLOADING");
    const nativesDir = this.instances.nativesDirectory(instanceId, resolved.id);
    let provisionedPaused = 0;
    try {
      const provisioned = await this.downloads.provision(resolved, {
        nativesDir,
        mirrorVersionId: instance.minecraftVersion,
        onAssetsPlanned: (requests) => this.trackAssets(s, requests),
        shouldStop: () => s.control !== "run",
      });
      provisionedPaused = provisioned.paused;
      if (provisioned.failed > 0 && provisionedPaused === 0 && s.control === "run") {
        throw new AppError("DOWNLOAD_FAILED", `${provisioned.failed} 个游戏资源文件下载失败或被取消，请重试安装`, 502);
      }
      if (provisioned.assetIndex && provisionedPaused === 0) {
        const aggregate = s.pending.get(this.config.assetsDir);
        if (aggregate !== undefined) {
          s.completedBytes += aggregate;
          s.pending.delete(this.config.assetsDir);
        }
        s.assetFiles?.clear();
      }
    } catch (err) {

      if (s.control === "cancel") {
        this.setPhase(instanceId, s, instance.id, "CANCELLED");
        return;
      }
      if (s.control === "pause" || this.pausedPendingCount(s) > 0) {
        this.setPhase(instanceId, s, instance.id, "PAUSED");
        return;
      }
      throw err;

    }
    // A file the user paused from the Downloads page must hold the install:
    // resume those files (or click 继续) before we may proceed to READY.
    const pausedAfterProvision =
      provisionedPaused > 0 ? provisionedPaused : this.pausedPendingCount(s);
    if (pausedAfterProvision > 0) {
      this.setStage(
        s,
        `安装被暂停：${pausedAfterProvision} 个文件已在下载页面暂停。请先在下载页恢复这些文件，再点击「继续」完成安装。`,
      );
      this.setPhase(instanceId, s, instance.id, "PAUSED");
      return;
    }
    if (!(await this.yieldIfStop(instanceId, s))) return;

    // INSTALLING: instance-scoped auto-dependencies (Fabric API, QSL, ...).
    this.setPhase(instanceId, s, instance.id, "INSTALLING");
    const depsStartedAt = Date.now();
    this.setStage(s, `安装实例依赖… 已用时 0s`);
    s.heartbeat = setInterval(() => {
      this.setStage(s, `安装实例依赖… 已用时 ${Math.round((Date.now() - depsStartedAt) / 1000)}s`);
    }, 1000);
    try {
      await this.autoDeps.installForInstance(instance.id, instance.minecraftVersion, instance.loader);
    } finally {
      if (s.heartbeat) clearInterval(s.heartbeat);
      delete s.heartbeat;
    }
    if (!(await this.yieldIfStop(instanceId, s))) return;

    // Safety net: dependencies may also have been paused from the Downloads
    // page. Re-check before FINALIZING so a paused file can never slip past
    // into a READY instance (#UX-1).
    const pausedAfterDeps = this.pausedPendingCount(s);
    if (pausedAfterDeps > 0) {
      this.setStage(
        s,
        `安装被暂停：${pausedAfterDeps} 个文件已在下载页面暂停。请先在下载页恢复这些文件，再点击「继续」完成安装。`,
      );
      this.setPhase(instanceId, s, instance.id, "PAUSED");
      return;
    }
    if (!(await this.yieldIfStop(instanceId, s))) return;

    // FINALIZING: complete integrity check (§32). The download pipeline already
    // SHA1-verifies every artifact it fetches, so this is a lightweight "safety
    // net" that catches anything missing/skipped before we mark the instance READY.
    this.setPhase(instanceId, s, instance.id, "FINALIZING");
    const integrity = await this.verifyInstallation(instance);
    if (integrity.length > 0) {
      throw new IntegrityVerificationError(integrity);
    }
    if (isBinaryPatchLoader(instance.loader)) {
      await this.verifyLoaderArtifacts(instance);
    }

    if (!(await this.yieldIfStop(instanceId, s))) return;

    this.setPhase(instanceId, s, instance.id, "READY");
  }

  /**
   * Completeness check before READY: version.json, client jar, every resolved
   * library/native artifact, the extracted natives dir, and the asset index
   * must all be present and non-empty on disk (§32). Returns the list of
   * missing artifacts, or an empty array when the instance is complete.
   */
  private async verifyInstallation(instance: {
    id: string;
    minecraftVersion: string;
    loader: string;
    loaderVersion: string | null;
  }): Promise<Array<{ path: string; reason: string }>> {
    const missing: Array<{ path: string; reason: string }> = [];
    const check = (p: string, expected?: string): void => {
      let ok = false;
      try {
        const st = fs.statSync(p);
        ok = st.isFile() && st.size > 0;
      } catch {
        ok = false;
      }
      if (!ok) missing.push({ path: p, reason: expected ?? "file missing or empty" });
    };

    const versionId = await resolveInstallVersionId(this.loaders, this.versions, instance);
    const resolved = await this.versions.resolve(versionId);

    // Vanilla metadata lives in the cache dir and was just proven loadable by
    // resolve(); only loader profiles are stored under versions/.
    if (versionId !== instance.minecraftVersion) {
      const safeId = versionId.replace(/[^a-zA-Z0-9._-]/g, "_");
      check(path.join(this.config.versionsDir, safeId, `${safeId}.json`), versionId);
    }


    // client jar
    const client = this.downloads.clientJarPath(resolved);
    check(client, "game client jar");

    // libraries + native jars (skip locally-produced loader artifacts; those are
    // validated separately by verifyLoaderClientForgeMarker)
    const resolver = new LibraryResolver(this.config);
    const resolution = resolver.resolve(resolved.libraries, currentRuntime());
    for (const lib of [...resolution.classpath, ...resolution.natives]) {
      if (lib.artifact.producedLocally) continue;
      check(lib.artifact.file, lib.name);
    }

    // extracted natives dir (must contain at least one extracted file)
    if (resolution.natives.length > 0) {
      const nativesDir = this.instances.nativesDirectory(instance.id, resolved.id);
      let extracted = false;
      try {
        extracted = fs
          .readdirSync(nativesDir, { recursive: true })
          .some((e) => typeof e === "string" && fs.statSync(path.join(nativesDir, e)).isFile());
      } catch {
        extracted = false;
      }
      if (!extracted) missing.push({ path: nativesDir, reason: "natives not extracted" });
    }

    // asset index
    if (resolved.assetIndex && resolved.assetIndex.id) {
      const safeIndex = resolved.assetIndex.id.replace(/[^a-zA-Z0-9._-]/g, "_");
      const indexPath = path.join(this.config.assetIndexesDir, `${safeIndex}.json`);
      check(indexPath, "asset index");
      if (fs.existsSync(indexPath)) {
        try {
          const index = JSON.parse(fs.readFileSync(indexPath, "utf8")) as Parameters<AssetService["plan"]>[0];
          if (index?.objects) {
            const { requests } = await this.assets.plan(index);
            for (const r of requests) missing.push({ path: r.dest, reason: "asset missing" });
          }
        } catch {
          missing.push({ path: indexPath, reason: "asset index unreadable" });
        }
      }
    }


    return missing;
  }

  /** Returns false when the session is being paused/cancelled and should stop. */
  private async yieldIfStop(instanceId: string, s: Session): Promise<boolean> {
    if (s.control === "cancel") {
      this.setPhase(instanceId, s, instanceId, "CANCELLING");
      this.setPhase(instanceId, s, instanceId, "CANCELLED");
      return false;
    }
    if (s.control === "pause") {
      if (s.phase === "DOWNLOADING" || s.phase === "INSTALLING") {
        this.setPhase(instanceId, s, instanceId, "PAUSED");
        return false;
      }
      // Pause outside DOWNLOADING (e.g. PREPARING/INSTALLING): acknowledge in
      // the message so the user sees "pause requested, will take effect at
      // download" instead of clicking pause with zero visible feedback. (#13)
      this.setStage(s, "已请求暂停，将在下载阶段生效…");
    }
    return true;
  }

  /**
   * Number of this install's pending files the user paused from the Downloads
   * page. A paused task is NOT terminal and NOT a failure — if any file waits
   * for resume we must hold the install in PAUSED instead of marking it READY,
   * otherwise the user sees "installed ✓" for an incomplete game (#UX-1).
   */
  private pausedPendingCount(s: Session): number {
    let count = 0;
    for (const t of this.downloadManager.list()) {
      if (this.owns(s, t.dest) && t.status === "paused") count += 1;

    }
    return count;
  }

  private owns(s: Session, dest: string): boolean {
    return s.pending.has(dest) || s.assetFiles?.has(dest) === true;
  }

  private trackAssets(s: Session, requests: DownloadRequest[]): void {
    s.assetFiles = new Map(requests.map((r) => [r.dest, r.size ?? 0]));
    if (s.control === "run") return;
    for (const t of this.downloadManager.list()) {
      if (!s.assetFiles.has(t.dest)) continue;
      if (s.control === "cancel") {
        if (["pending", "downloading", "paused"].includes(t.status)) this.downloadManager.cancel(t.taskId);
      } else if (t.status === "pending" || t.status === "downloading") {
        this.downloadManager.pause(t.taskId);
      }
    }
  }

  /** A cancelled build may still be running
 in the shared store; adapters do not
   * yet provide cancellation. Stop waiting, but do not treat it as terminated. */
  private async runLoaderBuildWithCancel(
    s: Session,
    fn: () => Promise<unknown>,
  ): Promise<boolean> {
    if (s.control === "cancel") return true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const cancelled = new Promise<true>((resolve) => {
      timer = setInterval(() => {
        if (s.control === "cancel") resolve(true);
      }, 250);
      timer.unref?.();
    });
    try {
      return await Promise.race([cancelled, Promise.resolve().then(fn).then(() => false as const)]);
    } finally {
      if (timer) clearInterval(timer);
    }
  }

  private async verifyLoaderArtifacts(instance: {
    id: string;
    minecraftVersion: string;
    loader: string;
    loaderVersion: string | null;
  }): Promise<void> {
    const versionId = await resolveInstallVersionId(this.loaders, this.versions, instance);
    const resolved = await this.versions.resolve(versionId);
    const { classpath } = new LibraryResolver(this.config).resolve(resolved.libraries, currentRuntime());
    const missing = missingLoaderArtifacts(requiredLoaderArtifacts({
      versionsDir: this.config.versionsDir,
      librariesDir: this.config.librariesDir,
      versionId,
      libraries: classpath,
      gameArgs: resolved.arguments?.game,
    }));
    if (missing.length > 0) {
      throw new AppError(
        "FORGE_PATCH_FAILED",
        `Loader files are missing: ${missing.map((f) => path.basename(f)).join(", ")}. Please reinstall the loader.`,
        500,
      );
    }
  }

  private fail(instanceId: string, s: Session, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    s.error = message;
    // setPhase persists lastError and then publishes one FAILED snapshot.
    this.setPhase(instanceId, s, instanceId, "FAILED");
    if (s.phase === "FAILED") return;
    // The session had already reached another terminal phase: still record it.
    void this.instances.setStatus(instanceId, "BROKEN", { lastError: message }).catch((persistErr) => {
      this.logger.error({ instanceId, err: persistErr }, "failed to persist install failure");
    });
    this.publish(instanceId, s);
  }

  // ---------------------------------------------------------------------------
  // progress + events
  // ---------------------------------------------------------------------------

  private onDownloadProgress = (instanceId: string) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (snap: { dest: string }): void => {
      const s = this.sessions.get(instanceId);
      if (!s || s.phase !== "DOWNLOADING") return;
      // Only react to progress of tasks owned by this install; prevents cross-
      // instance broadcasting when multiple installs run concurrently (#8).
      if (!this.owns(s, snap.dest)) return;
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          const cs = this.sessions.get(instanceId);
          if (cs && cs.phase === "DOWNLOADING") this.publish(instanceId, cs);
        }, PROGRESS_FLUSH_MS);
        timer.unref?.();
      }
    };
  };

  private onTaskCompleted =
    (instanceId: string) =>
    (snap: { id: string; dest: string }): void => {
      const s = this.sessions.get(instanceId);
      if (!s) return;
      const assetSize = s.assetFiles?.get(snap.dest);
      if (assetSize !== undefined) {
        s.assetFiles!.delete(snap.dest);
        const remaining = s.pending.get(this.config.assetsDir);
        if (remaining !== undefined) {
          const credited = Math.min(assetSize, remaining);
          s.completedBytes += credited;
          s.pending.set(this.config.assetsDir, remaining - credited);
        }
        return;
      }
      if (!s.pending.has(snap.dest)) return;
      s.completedBytes += s.pending.get(snap.dest) ?? 0;
      s.pending.delete(snap.dest);

    };

  /**
   * Returns a throttled callback that folds the loader adapter's per-file
   * `(downloaded, total)` reports into cumulative session bytes and re-publishes
   * the snapshot at PROGRESS_FLUSH_MS. A new file is detected when its
   * content-length differs from the previous file's, so the completed bytes of
   * prior files (`base`) roll forward without double counting mirror retries of
   * the same file.
   */
  private onLoaderProgress = (instanceId: string) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (downloaded: number, total: number): void => {
      const s = this.sessions.get(instanceId);
      const lb = s?.loaderBytes;
      if (!s || !lb) return;
      if (total > 0 && total !== lb.lastFileTotal) {
        // a new file started; roll the fully-downloaded previous file into base
        lb.base += lb.lastFileTotal;
        lb.lastFileTotal = total;
      }
      lb.downloaded = lb.base + downloaded;
      lb.total = lb.base + total;
      const now = Date.now();
      const dt = now - lb.lastSampleAt;
      if (dt >= 500) {
        const dBytes = lb.downloaded - lb.lastSampleBytes;
        lb.speedBps = dBytes > 0 ? Math.round((dBytes * 1000) / dt) : lb.speedBps;
        lb.lastSampleBytes = lb.downloaded;
        lb.lastSampleAt = now;
      }
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          const cs = this.sessions.get(instanceId);
          if (cs && cs.loaderBytes) this.publish(instanceId, cs);
        }, PROGRESS_FLUSH_MS);
        timer.unref?.();
      }
    };
  };

  private setStage(s: Session, stage: string): void {
    if (s.stage !== stage) s.stage = stage;
    this.publish(s.instanceId, s);
  }

  private setPhase(instanceId: string, s: Session, _instance: string, phase: InstallPhase): void {
    void _instance;
    try {
      transition(s.phase, phase);
    } catch (err) {
      this.logger.warn({ instanceId, from: s.phase, to: phase }, "skipping illegal phase transition");
      return;
    }
    s.phase = phase;
    const status = instanceStatusForPhase(phase);
    const persisted =
      phase === "READY"
        ? this.instances.setStatus(instanceId, status, {
            installedAt: new Date(),
            lastError: null,
          })
        : phase === "FAILED" && s.error !== undefined
          ? this.instances.setStatus(instanceId, status, { lastError: s.error })
          : this.instances.setStatus(instanceId, status);
    if (TERMINAL_PHASES.has(phase)) {
      // Persist the terminal status BEFORE publishing the WebSocket snapshot.
      // The UI clears its live chip and refetches /instances on READY/FAILED/
      // CANCELLED; publishing first races that refetch against this DB write
      // and briefly (or, with a slow write, visibly) resurrects "安装中".
      void persisted
        .catch((err) => {
          this.logger.error({ instanceId, phase, err }, "failed to persist terminal install phase");
        })
        .finally(() => this.publish(instanceId, s));
      return;
    }
    void persisted.catch((err) => {
      this.logger.error({ instanceId, phase, err }, "failed to persist install phase");
    });
    this.publish(instanceId, s);
  }

  private toSnapshot(instanceId: string, s: Session): InstallationSnapshot {
    const plan = s.plan;

    // Pre-plan phases (loader build) have no install plan, so report the loader
    // build's own cumulative download bytes instead of a fixed 0 B / 0 B.
    const lb = !plan && s.loaderBytes && s.loaderBytes.total > 0 ? s.loaderBytes : null;

    // With a plan: report overall presence — bytes already cached on disk count
    // as done against the full plan size — so a fully-cached install shows 100%
    // / full size instead of a misleading "0 B / 0 B" during post-download phases.
    const totalBytes = lb ? lb.total : (plan?.totalBytes ?? 0);
    const effectiveDone = lb ? lb.downloaded : s.completedBytes + (plan?.cachedBytes ?? 0);
    const tasksDone = plan ? plan.pendingFiles - s.pending.size : 0;
    const speedBps = lb ? lb.speedBps : this.downloadManager.stats().aggregateSpeedBps;
    const etaSec =
      speedBps > 0 ? Math.round(Math.max(0, totalBytes - effectiveDone) / speedBps) : null;
    const progressPct = totalBytes > 0 ? (effectiveDone / totalBytes) * 100 : s.phase === "READY" ? 100 : 0;

    return {
      instanceId,
      phase: s.phase,
      instanceStatus: instanceStatusForPhase(s.phase),
      progressPct: Math.min(100, Math.max(0, progressPct)),
      downloadedBytes: Math.round(effectiveDone),
      totalBytes,
      speedBps,
      etaSec,
      tasksDone,
      tasksTotal: plan?.pendingFiles ?? 0,
      ...(s.error !== undefined ? { error: s.error } : {}),
      ...(s.stage !== undefined ? { message: s.stage } : {}),
      updatedAt: Date.now(),
    };
  }

  private publish(instanceId: string, s: Session, snap?: InstallationSnapshot): void {
    if (["READY", "FAILED", "CANCELLED"].includes(s.phase)) delete s.stage;
    const payload: InstallationSnapshot = snap ?? this.toSnapshot(instanceId, s);
    this.bus.publish(Events.INSTALL, payload, instanceId);
    if (["READY", "FAILED", "CANCELLED"].includes(s.phase)) {
      s.trackerOff();
      this.sessions.delete(instanceId);
    }
  }
}
