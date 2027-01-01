import { createEffect, createSignal, onCleanup, type Accessor } from "solid-js";

/**
 * Becomes true after the browser has painted the current page shell.
 * Route switches stay immediate; network work starts on the next frames.
 */
export function useAfterPaint(active: Accessor<boolean>): Accessor<boolean> {
  const [ready, setReady] = createSignal(false);
  let painted = false;

  createEffect(() => {
    if (!active() || painted) return;

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    let timer = 0;

    const markReady = (): void => {
      if (cancelled) return;
      painted = true;
      setReady(true);
    };

    if (typeof requestAnimationFrame === "function") {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(markReady);
      });
    }
    // Hidden or throttled tabs may pause rAF; keep fetch from stalling forever.
    timer = window.setTimeout(markReady, 48);

    onCleanup(() => {
      cancelled = true;
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (timer) window.clearTimeout(timer);
    });
  });

  return () => active() && ready();
}
