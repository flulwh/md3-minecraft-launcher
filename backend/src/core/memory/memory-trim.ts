import type { AppContainer } from "../../container.js";
import { resetNewsCache } from "../news/news-service.js";
import { Events } from "../../websocket/events.js";
import { trimMachineMemory, type MachineTrimReport } from "./system-wide-trim.js";

export interface MemoryTrimResult {
  heapBeforeMb: number;
  heapAfterMb: number;
  rssBeforeMb: number;
  rssAfterMb: number;
  machine?: MachineTrimReport;
  cleared: {
    marketEntries: number;
    expiredSharedEntries: number;
    downloadRecords: number;
    logEntries: number;
    newsCache: boolean;
    sharedMemory: boolean;
    gc: boolean;
  };
}

function mb(bytes: number): number {
  return Math.round((bytes / 1024 / 1024) * 10) / 10;
}

function runGc(): boolean {
  const gc = (globalThis as { gc?: () => void }).gc;
  if (typeof gc !== "function") return false;
  gc();
  return true;
}

/**
 * Releases idle backend memory that is safe to drop:
 * market/version response caches, settled download bookkeeping, surplus logs,
 * and the news snapshot. Prisma stays connected because the API still needs
 * the query engine while the process is alive. Disk cache files are kept.
 */
export async function trimBackendMemory(c: AppContainer, reason: "idle" | "manual"): Promise<MemoryTrimResult> {
  const before = process.memoryUsage();
  c.bus.publish(Events.MEMORY_TRIM, { phase: "start", reason, progress: 8, label: "正在收集可释放的缓存" });

  const expiredSharedEntries = 0;
  c.cachedFetcher.invalidateMemory();
  c.bus.publish(Events.MEMORY_TRIM, { phase: "progress", reason, progress: 28, label: "已清空版本清单缓存" });

  const marketEntries = c.market.clearMemory();
  resetNewsCache();
  c.bus.publish(Events.MEMORY_TRIM, { phase: "progress", reason, progress: 52, label: "已清空内容与动态缓存" });

  const downloadRecords = c.downloadManager.pruneSettled();
  const logEntries = c.logs.trimTo(400);
  c.bus.publish(Events.MEMORY_TRIM, { phase: "progress", reason, progress: 74, label: "正在回收空闲堆" });

  const gc = runGc();
  await new Promise((resolve) => setImmediate(resolve));
  runGc();

  let machine: MachineTrimReport | undefined;
  if (reason === "manual") {
    c.bus.publish(Events.MEMORY_TRIM, { phase: "progress", reason, progress: 86, label: "正在释放本机可回收内存" });
    try {
      machine = await trimMachineMemory();
    } catch (err) {
      c.logger.warn({ err }, "machine memory trim failed");
    }
  }

  const after = process.memoryUsage();
  const result: MemoryTrimResult = {
    heapBeforeMb: mb(before.heapUsed),
    heapAfterMb: mb(after.heapUsed),
    rssBeforeMb: mb(before.rss),
    rssAfterMb: mb(after.rss),
    ...(machine !== undefined ? { machine } : {}),
    cleared: {
      marketEntries,
      expiredSharedEntries,
      downloadRecords,
      logEntries,
      newsCache: true,
      sharedMemory: true,
      gc,
    },
  };
  c.bus.publish(Events.MEMORY_TRIM, {
    phase: "done",
    reason,
    progress: 100,
    label: "内存已清理",
    ...result,
  });
  c.logger.info({ reason, ...result }, "backend memory trimmed");
  return result;
}

export function startIdleMemoryTrim(c: AppContainer): { stop: () => void; touch: () => void } {
  let lastActivity = Date.now();
  let lastTrim = 0;
  let running = false;
  const idleMs = 20_000;
  const cooldownMs = 90_000;

  const touch = (): void => {
    lastActivity = Date.now();
  };

  const timer = setInterval(() => {
    if (running) return;
    const stats = c.downloadManager.stats();
    if (stats.active > 0 || stats.queued > 0) {
      touch();
      return;
    }
    const now = Date.now();
    if (now - lastActivity < idleMs) return;
    if (now - lastTrim < cooldownMs) return;
    running = true;
    lastTrim = now;
    void trimBackendMemory(c, "idle").finally(() => {
      running = false;
      touch();
    });
  }, 5_000);
  timer.unref?.();

  return {
    stop: () => {
      clearInterval(timer);
    },
    touch,
  };
}
