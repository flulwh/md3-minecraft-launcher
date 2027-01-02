import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { HttpClient } from "../../infrastructure/http/http-client.js";
import { hashFile } from "../../utils/hash.js";
import { throttleDownloadBytes } from "./download-throttle.js";
import {
  ChecksumAlgorithm,
  DownloadKind,
  DownloadRequest,
  DownloadStatus,
  DownloadTaskSnapshot,
} from "./types.js";

const PROGRESS_EMIT_INTERVAL_MS = 250;
const SPEED_WINDOW_MS = 5000;
const MAX_ATTEMPTS_PER_URL = 3;
/** Abort a download that stops receiving bytes (server keeps socket open). */
const STALL_TIMEOUT_MS = 30_000;

interface ContentRange {
  start: number;
  end: number;
  total: number | null;
}

function parseContentRange(header: string | null | undefined): ContentRange | null {
  if (!header) return null;
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === "*" ? null : Number(match[3]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (total !== null && (!Number.isSafeInteger(total) || total < end + 1)) return null;
  if (end < start) return null;
  return { start, end, total };
}

export class DownloadInterruptedError extends Error {
  constructor(public readonly reason: "paused" | "cancelled") {
    super(reason);
    this.name = "DownloadInterruptedError";
  }
}

export class DownloadVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadVerificationError";
  }
}

interface SpeedSample {
  t: number;
  bytes: number;
}

/**
 * A single downloadable artifact: owns its IO lifecycle (streaming, hashing,
 * verification, resume). The manager only schedules tasks and forwards events.
 */
export class DownloadTask {
  readonly id: string;
  readonly request: DownloadRequest;

  private statusValue: DownloadStatus = "pending";
  private receivedValue = 0;
  private totalBytesValue: number | null;
  private errorValue: string | undefined;

  private pauseRequested = false;
  private cancelRequested = false;
  private currentAbort: AbortController | null = null;

  private readonly samples: SpeedSample[] = [];
  private lastEmitAt = 0;
  private attemptsValue = 0;

  constructor(
    id: string,
    request: DownloadRequest,
    private readonly deps: { http: HttpClient; config: AppConfig; logger: Logger },
  ) {
    this.id = id;
    this.request = request;
    this.totalBytesValue = request.size ?? null;
  }

  requestPriority(): number {
    return this.request.priority ?? 100;
  }

  setPriority(priority: number): void {
    this.request.priority = priority;
  }

  get status(): DownloadStatus {
    return this.statusValue;
  }

  get received(): number {
    return this.receivedValue;
  }

  get totalBytes(): number | null {
    return this.totalBytesValue;
  }

  snapshot(): DownloadTaskSnapshot {
    const expected = this.expectedChecksum();
    return {
      taskId: this.id,
      kind: this.request.kind,
      dest: this.request.dest,
      status: this.statusValue,
      receivedBytes: this.receivedValue,
      totalBytes: this.totalBytesValue,
      progressPct: this.progressPct(),
      speedBps: this.speedBps(),
      etaSec: this.etaSec(),
      retryCount: this.attemptsValue,
      ...(this.request.urls.length > 0 ? { urls: this.request.urls } : {}),
      ...(this.request.urls[0] !== undefined ? { url: this.request.urls[0] } : {}),
      ...(this.request.provider !== undefined ? { provider: this.request.provider } : {}),
      ...(this.request.priority !== undefined ? { priority: this.request.priority } : {}),
      ...(expected !== null
        ? { hashAlgorithm: expected.algorithm, hashValue: expected.value }
        : {}),
      ...(this.errorValue !== undefined ? { error: this.errorValue } : {}),
    };
  }

  /** Resolves the integrity hash the artifact must match, if any. */
  private expectedChecksum(): { algorithm: ChecksumAlgorithm; value: string } | null {
    if (this.request.checksum) return this.request.checksum;
    if (this.request.sha1) return { algorithm: "sha1", value: this.request.sha1 };
    return null;
  }

  progressPct(): number {
    const total = this.request.size ?? this.totalBytesValue ?? 0;
    if (total <= 0) return 0;
    return Math.min(100, Math.round((this.receivedValue / total) * 1000) / 10);
  }

  speedBps(): number {
    const now = Date.now();
    const cutoff = now - SPEED_WINDOW_MS;
    while (this.samples.length > 2 && this.samples[0]!.t < cutoff) this.samples.shift();
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    if (!first || !last || last.t <= first.t) return 0;
    return Math.max(0, ((last.bytes - first.bytes) / (last.t - first.t)) * 1000);
  }

  etaSec(): number | null {
    const total = this.request.size ?? this.totalBytesValue;
    if (!total || total <= 0) return null;
    const speed = this.speedBps();
    if (speed < 1) return null;
    return Math.ceil(Math.max(0, total - this.receivedValue) / speed);
  }

  /** Thread-safe pause request; takes effect at the next IO tick. */
  requestPause(): void {
    if (this.statusValue === "downloading" || this.statusValue === "pending") {
      this.pauseRequested = true;
      this.currentAbort?.abort();
    }
  }

  requestCancel(): void {
    this.cancelRequested = true;
    this.currentAbort?.abort();
  }

  /** Cancel a queued or already-paused task, when no stream owns its .part file. */
  cancelBeforeStart(): void {
    this.cancelRequested = true;
    this.pauseRequested = false;
    this.removePart();
    this.statusValue = "cancelled";
  }

  prepareResume(): void {
    this.pauseRequested = false;
    this.cancelRequested = false;
    this.errorValue = undefined;
    this.statusValue = "pending";
  }

  /** Marks a still-queued task as paused without aborting any IO. */
  hold(): void {
    if (this.statusValue === "pending") {
      this.statusValue = "paused";
    }
  }

  /**
   * Runs the download to completion.
   * Resolves when the artifact is verified on disk.
   * Rejects with DownloadInterruptedError on pause/cancel, other Error on failure.
   */
  async run(events: EventEmitter): Promise<void> {
    const partFile = `${this.request.dest}.part`;
    fs.mkdirSync(path.dirname(this.request.dest), { recursive: true });

    if (await this.finalFileValid()) {
      this.receivedValue = this.request.size ?? fs.statSync(this.request.dest).size;
      this.totalBytesValue = this.receivedValue;
      this.statusValue = "completed";
      this.emitProgress(events);
      return;
    }

    let urlIndex = 0;
    let attempt = 0;

    while (true) {
      this.throwIfRequested();

      const url = this.request.urls[urlIndex];
      if (!url) throw new DownloadVerificationError(`No usable mirror left for ${this.request.dest}`);

      const offsetBefore = this.readPartSize(partFile);
      const controller = new AbortController();
      this.currentAbort = controller;

      try {
        this.statusValue = "downloading";
        await this.streamOnce(url, partFile, offsetBefore, controller.signal, events);

        fs.renameSync(partFile, this.request.dest);
        this.totalBytesValue = this.receivedValue;
        this.statusValue = "completed";
        this.emitProgress(events);
        return;
      } catch (err) {
        this.currentAbort = null;

        if (this.cancelRequested || this.pauseRequested) {
          this.throwIfRequested();
        }

        const verificationFailure = err instanceof DownloadVerificationError;
        const httpStatusFailure = err instanceof Error && /^HTTP \d{3}/.test(err.message);

        if (verificationFailure) {
          // corrupted partial data: discard and restart cleanly
          this.removePart();
        }

        if (httpStatusFailure && urlIndex < this.request.urls.length - 1) {
          urlIndex += 1;
          attempt = 0;
          continue;
        }

        attempt += 1;
        this.attemptsValue = attempt;
        if (attempt >= MAX_ATTEMPTS_PER_URL) {
          if (urlIndex < this.request.urls.length - 1) {
            urlIndex += 1;
            attempt = 0;
            continue;
          }
          this.statusValue = "failed";
          this.errorValue = err instanceof Error ? err.message : String(err);
          throw err;
        }

        const backoffMs = 400 * 2 ** attempt;
        await this.interruptibleSleep(backoffMs);
      } finally {
        this.currentAbort = null;
      }
    }
  }

  private throwIfRequested(): void {
    if (this.cancelRequested) {
      this.removePart();
      this.statusValue = "cancelled";
      throw new DownloadInterruptedError("cancelled");
    }
    if (this.pauseRequested) {
      this.statusValue = "paused";
      throw new DownloadInterruptedError("paused");
    }
  }

  private async interruptibleSleep(ms: number): Promise<void> {
    const step = 50;
    let waited = 0;
    while (waited < ms) {
      if (this.cancelRequested || this.pauseRequested) this.throwIfRequested();
      await new Promise((r) => setTimeout(r, step));
      waited += step;
    }
  }

  private async streamOnce(
    url: string,
    partFile: string,
    offset: number,
    signal: AbortSignal,
    events: EventEmitter,
  ): Promise<void> {
    const res = await this.deps.http.openStream(
      url,
      offset > 0
        ? { rangeStart: offset, signal }
        : { signal },
    );

    try {
      if (res.status >= 400) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }

      if (res.status === 206) {
        const range = parseContentRange(res.contentRange);
        if (!range || range.start !== offset) {
          throw new DownloadVerificationError(
            `Invalid Content-Range for ${path.basename(this.request.dest)}: expected byte ${offset}, got ${res.contentRange ?? "missing"}`,
          );
        }
        if (this.request.size !== undefined && range.total !== null && range.total !== this.request.size) {
          throw new DownloadVerificationError(
            `Content-Range total mismatch for ${path.basename(this.request.dest)}: expected ${this.request.size}, got ${range.total}`,
          );
        }
        if (res.contentLength !== null && range.end - range.start + 1 !== res.contentLength) {
          throw new DownloadVerificationError(
            `Content-Length disagrees with Content-Range for ${path.basename(this.request.dest)}`,
          );
        }
      }

      const resumed = res.status === 206 && offset > 0;
      const expected = this.expectedChecksum();
      const hash: crypto.Hash | null = expected ? crypto.createHash(expected.algorithm) : null;

      let writeStream: fs.WriteStream;
      if (resumed) {
        if (hash) await this.hashPrefix(partFile, hash);
        writeStream = fs.createWriteStream(partFile, { flags: "a" });
        this.receivedValue = offset;
      } else {
        this.receivedValue = 0;
        writeStream = fs.createWriteStream(partFile, { flags: "w" });
      }

      if (res.contentLength !== null) {
        this.totalBytesValue = this.receivedValue + res.contentLength;
      } else if (!resumed && this.request.size !== undefined) {
        this.totalBytesValue = this.request.size;
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let stallTimer: NodeJS.Timeout | null = null;
        const failOnce = (err: unknown): void => {
          if (settled) return;
          settled = true;
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
          res.stream.destroy();
          writeStream.destroy();
          reject(err instanceof Error ? err : new Error(String(err)));
        };
        // A server that stops sending bytes but keeps the socket open would
        // otherwise hang this download forever; abort and let the retry /
        // mirror-fallback logic take over.
        const armStall = (): void => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            failOnce(new Error(`Download stalled: no data for ${STALL_TIMEOUT_MS / 1000}s`));
          }, STALL_TIMEOUT_MS);
          stallTimer.unref?.();
        };
        armStall();

        res.stream.on("data", (chunk: Buffer) => {
          armStall();
          this.receivedValue += chunk.length;
          hash?.update(chunk);
          this.samples.push({ t: Date.now(), bytes: this.receivedValue });
          this.emitThrottled(events);
          res.stream.pause();
          void throttleDownloadBytes(chunk.length).finally(() => {
            if (!settled) res.stream.resume();
          });
        });
        res.stream.on("error", failOnce);
        writeStream.on("error", failOnce);
        writeStream.on("finish", () => {
          if (settled) return;

          if (expected && hash) {
            const actual = hash.digest("hex");
            if (actual.toLowerCase() !== expected.value.toLowerCase()) {
              failOnce(new DownloadVerificationError(
                `Hash mismatch for ${path.basename(this.request.dest)}: expected ${expected.value}, got ${actual}`,
              ));
              return;
            }
          }
          if (this.request.size !== undefined && this.receivedValue !== this.request.size) {
            failOnce(new DownloadVerificationError(
              `Size mismatch for ${path.basename(this.request.dest)}: expected ${this.request.size}, got ${this.receivedValue}`,
            ));
            return;
          }
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
          settled = true;
          resolve();
        });

        res.stream.pipe(writeStream);
      });
    } finally {
      res.stream.destroy();
    }
  }

  private emitThrottled(events: EventEmitter): void {
    const now = Date.now();
    if (now - this.lastEmitAt >= PROGRESS_EMIT_INTERVAL_MS) {
      this.lastEmitAt = now;
      this.emitProgress(events);
    }
  }

  private emitProgress(events: EventEmitter): void {
    events.emit("progress", this.snapshot());
  }

  private async hashPrefix(file: string, hash: crypto.Hash): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const s = fs.createReadStream(file);
      s.on("data", (c: string | Buffer) => hash.update(c));
      s.on("error", reject);
      s.on("end", () => resolve());
    });
  }

  private readPartSize(partFile: string): number {
    try {
      return fs.statSync(partFile).size;
    } catch {
      return 0;
    }
  }

  private removePart(): void {
    try {
      fs.rmSync(`${this.request.dest}.part`, { force: true });
    } catch {
      /* best effort */
    }
  }

  private async finalFileValid(): Promise<boolean> {
    try {
      const st = fs.statSync(this.request.dest);
      if (st.size === 0) return false;
      // Existing bytes are trusted only when an integrity contract is present.
      // With neither a checksum nor a size, the only safe action is to fetch
      // the artifact again instead of treating any non-empty file as valid.
      const expected = this.expectedChecksum();
      if (!expected && this.request.size === undefined) return false;
      if (this.request.size !== undefined && st.size !== this.request.size) return false;
      if (expected) {
        const actual = await hashFile(this.request.dest, expected.algorithm);
        if (actual.toLowerCase() !== expected.value.toLowerCase()) return false;
      }
      return true;
    } catch {
      return false;
    }
  }
}
