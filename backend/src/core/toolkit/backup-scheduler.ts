import type { BackupDto, BackupCreateOptions } from "../../instance/BackupManager.js";
import type { Logger } from "../../config/logger.js";

export const SCHEDULED_LABEL = "scheduled";
const TICK_MS = 60_000;
const RETRY_MS = 15 * 60_000;
const HOUR_MS = 3_600_000;

export interface BackupSchedulerDeps {
  schedule(): { hours: number; since: number };
  listInstances(): Promise<Array<{ id: string; status: string; createdAt: string }>>;
  assertIdle(id: string): Promise<void>;
  listBackups(id: string): Promise<BackupDto[]>;
  createBackup(id: string, opts: BackupCreateOptions): Promise<unknown>;
  logger: Logger;
}

/** Creates periodic backups. Due times derive from stored backups, so restarts keep the cadence. */
export class BackupScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly retryAt = new Map<string, number>();

  constructor(private readonly deps: BackupSchedulerDeps) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(now = Date.now()): Promise<string[]> {
    const { hours, since } = this.deps.schedule();
    if (this.running || !(hours > 0)) return [];
    this.running = true;
    const done: string[] = [];
    try {
      for (const [id, at] of this.retryAt) if (at <= now) this.retryAt.delete(id);
      for (const instance of await this.deps.listInstances()) {
        if (this.deps.schedule().hours !== hours) break;
        if (instance.status !== "READY" || (this.retryAt.get(instance.id) ?? 0) > now) continue;
        try {
          const last = (await this.deps.listBackups(instance.id))
            .find((backup) => backup.kind === "auto" && backup.label === SCHEDULED_LABEL);
          const anchor = Math.max(since, Date.parse(last?.createdAt ?? instance.createdAt) || 0);
          if (now - anchor < hours * HOUR_MS) continue;
          await this.deps.assertIdle(instance.id); // busy instances are retried next tick
          try {
            await this.deps.createBackup(instance.id, { kind: "auto", label: SCHEDULED_LABEL });
            this.retryAt.delete(instance.id);
            done.push(instance.id);
          } catch (err) {
            this.retryAt.set(instance.id, now + RETRY_MS);
            this.deps.logger.warn({ err, instanceId: instance.id }, "scheduled backup failed");
          }
        } catch { /* busy or deleted meanwhile */ }
      }
    } catch (err) {
      this.deps.logger.warn({ err }, "backup scheduler tick failed");
    } finally {
      this.running = false;
    }
    return done;
  }
}
