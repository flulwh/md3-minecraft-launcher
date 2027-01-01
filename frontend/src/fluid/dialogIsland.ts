import { createEffect, createSignal, onCleanup } from "solid-js";
import { animateSurface } from "./compositor";
import { motionAllows } from "./prefs";

/** Release focus and pointer capture immediately; keep only the visual layer during exit. */
export function createOverlayPresence(open: () => boolean) {
  const [retained, retain] = createSignal(false);
  let layer: HTMLElement | undefined;
  createEffect(() => {
    if (open()) {
      retain(true);
      return;
    }
    if (!layer?.isConnected) {
      retain(false);
      return;
    }
    const exit = animateSurface(layer, { opacity: 1 }, { opacity: 0 }, "settle", 165);
    if (!exit) {
      retain(false);
      return;
    }
    let current = true;
    const done = () => { if (current) retain(false); };
    exit.finished.then(done, done);
    onCleanup(() => { current = false; exit.cancel(); });
  });
  return {
    ref: (el: HTMLElement) => { layer = el; },
    visible: () => open() || retained(),
  };
}

export function createDialogIslands() {
  let pointer: { x: number; y: number; at: number } | undefined;
  const remember = (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY, at: performance.now() };
  };
  const forget = () => { pointer = undefined; };
  window.addEventListener("pointerdown", remember, { passive: true, capture: true });
  window.addEventListener("keydown", forget, true);
  const grow = (panel: HTMLElement) => {
    if (!motionAllows()) return;
    const small = panel.matches(".fk-menu,.fk-select__panel,.account-profile-panel");
    const command = panel.matches(".fk-command");
    const fromPointer = pointer && performance.now() - pointer.at < 650 ? pointer : undefined;
    const anchor = fromPointer
      ? `${100 * fromPointer.x / window.innerWidth}% ${100 * fromPointer.y / window.innerHeight}%`
      : command || small ? "50% 0%" : "50% 50%";
    const start = command ? "translate3d(0,-14px,0) scale(.975)" :
      small ? "translate3d(0,10px,0) scale(.94)" : "translate3d(0,16px,0) scale(.936)";
    const animation = animateSurface(panel,
      { transformOrigin: anchor, opacity: 0.32, transform: start },
      { transformOrigin: anchor, opacity: 1, transform: "none" },
      small ? "snap" : "lift", small ? 245 : 385);
    return () => animation?.cancel();
  };
  return {
    bindings: {
      ".fk-dialog,.fk-command,.fk-menu,.fk-select__panel,.account-profile-panel": grow,
      ".fk-modal-layer__scrim,.fk-command-layer": (node: HTMLElement) => {
        const animation = animateSurface(node, { opacity: 0 }, { opacity: 1 }, "glide", 230);
        return () => animation?.cancel();
      },
    },
    dispose() {
      window.removeEventListener("pointerdown", remember, true);
      window.removeEventListener("keydown", forget, true);
    },
  };
}
