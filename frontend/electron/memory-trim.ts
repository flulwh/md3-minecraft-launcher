import { BrowserWindow, app, session } from "electron";
import v8 from "node:v8";
import vm from "node:vm";

export interface DesktopMemorySnapshot {
  workingSetMb: number;
  privateMb: number;
  processes: number;
}

function mb(kb: number): number {
  return Math.round((kb / 1024) * 10) / 10;
}

function runMainGc(): boolean {
  const existing = (globalThis as { gc?: () => void }).gc;
  if (typeof existing === "function") {
    existing();
    return true;
  }
  try {
    v8.setFlagsFromString("--expose-gc");
    const exposed = vm.runInNewContext("gc");
    if (typeof exposed === "function") {
      (exposed as () => void)();
      (globalThis as { gc?: () => void }).gc = exposed as () => void;
      return true;
    }
  } catch {
    /* main-process GC is best-effort */
  }
  return false;
}

export function readDesktopMemory(): DesktopMemorySnapshot {
  const metrics = app.getAppMetrics();
  let workingSet = 0;
  let priv = 0;
  for (const metric of metrics) {
    workingSet += metric.memory.workingSetSize;
    priv += metric.memory.privateBytes ?? 0;
  }
  return {
    workingSetMb: mb(workingSet),
    privateMb: mb(priv),
    processes: metrics.length,
  };
}

/** Clears HTTP cache and asks V8 to collect after the window has been idle. */
export async function trimDesktopMemory(): Promise<DesktopMemorySnapshot & { gc: boolean }> {
  const before = readDesktopMemory();
  try {
    await session.defaultSession.clearCache();
  } catch {
    /* cache clear is optional */
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    try {
      await win.webContents.session.clearCache();
    } catch {
      /* ignore */
    }
  }
  const gc = runMainGc();
  runMainGc();
  const after = readDesktopMemory();
  return { ...after, gc, workingSetMb: after.workingSetMb, privateMb: after.privateMb };
}

export function startDesktopIdleTrim(onTrim: () => void): () => void {
  let lastActive = Date.now();
  let lastTrim = 0;
  const timer = setInterval(() => {
    const wins = BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed());
    const busy = wins.some((win) => win.isFocused() && !win.isMinimized());
    if (busy) {
      lastActive = Date.now();
      return;
    }
    const now = Date.now();
    if (now - lastActive < 25_000) return;
    if (now - lastTrim < 120_000) return;
    lastTrim = now;
    void trimDesktopMemory().then(() => onTrim());
  }, 5_000);
  timer.unref?.();
  return () => clearInterval(timer);
}
