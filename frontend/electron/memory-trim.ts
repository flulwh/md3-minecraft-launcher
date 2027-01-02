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
  const sessions = new Set([session.defaultSession]);
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) sessions.add(win.webContents.session);
  }
  for (const target of sessions) {
    try {
      await target.clearCache();
    } catch {
      /* cache clear is optional */
    }
  }
  const gc = runMainGc();
  runMainGc();
  return { ...readDesktopMemory(), gc };
}

const IDLE_MS = 25_000;
const TRIM_COOLDOWN_MS = 120_000;

function isBusy(): boolean {
  return BrowserWindow.getAllWindows().some((win) => !win.isDestroyed() && win.isFocused() && !win.isMinimized());
}

/** Trims after the window has been unfocused for a while; driven by focus events, with no timer while focused. */
export function startDesktopIdleTrim(onTrim: () => void): () => void {
  let lastActive = Date.now();
  let lastTrim = 0;
  let timer: NodeJS.Timeout | undefined;

  const cancel = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (): void => {
    cancel();
    const due = Math.max(lastActive + IDLE_MS, lastTrim + TRIM_COOLDOWN_MS);
    timer = setTimeout(() => {
      timer = undefined;
      if (isBusy()) return;
      lastTrim = Date.now();
      void trimDesktopMemory().then(() => onTrim());
      schedule();
    }, Math.max(0, due - Date.now()));
    timer.unref?.();
  };
  const onFocus = (): void => {
    lastActive = Date.now();
    cancel();
  };
  const onBlur = (): void => {
    lastActive = Date.now();
    schedule();
  };

  app.on("browser-window-focus", onFocus);
  app.on("browser-window-blur", onBlur);
  if (!isBusy()) schedule();
  return () => {
    cancel();
    app.off("browser-window-focus", onFocus);
    app.off("browser-window-blur", onBlur);
  };
}
