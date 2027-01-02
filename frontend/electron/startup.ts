import fs from "node:fs";

/** Batches startup log lines and writes them off the critical path. */
export function createStartupLog(file: () => string, flushDelayMs = 2000): (line: string) => void {
  let pending: string[] = [];
  let timer: NodeJS.Timeout | undefined;
  const flush = (): void => {
    timer = undefined;
    const text = pending.join("");
    pending = [];
    try {
      fs.appendFile(file(), text, "utf8", () => undefined);
    } catch {
      /* diagnostics are optional */
    }
  };
  return (line) => {
    pending.push(`${line}\n`);
    if (timer) return;
    timer = setTimeout(flush, flushDelayMs);
    timer.unref?.();
  };
}

/** Collapses bursts of calls (window drags) into one trailing call. */
export function debounce(run: () => void, delayMs: number): { call: () => void; flush: () => void } {
  let timer: NodeJS.Timeout | undefined;
  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    run();
  };
  return {
    call: () => {
      clearTimeout(timer);
      timer = setTimeout(flush, delayMs);
    },
    flush,
  };
}

interface StartupWindow {
  once(event: "ready-to-show" | "closed", listener: () => void): unknown;
}

/**
 * Returns a gate that opens `settleMs` after the first frame, or after
 * `fallbackMs` when no frame arrives. Work queued on it runs once.
 */
export function createAfterStartup(win: StartupWindow, settleMs = 1500, fallbackMs = 8000): Promise<void> {
  return new Promise((resolve) => {
    let timer = setTimeout(open, fallbackMs);
    let opened = false;
    function open(): void {
      if (opened) return;
      opened = true;
      clearTimeout(timer);
      resolve();
    }
    win.once("ready-to-show", () => {
      if (opened) return;
      clearTimeout(timer);
      timer = setTimeout(open, settleMs);
    });
    win.once("closed", open);
  });
}
