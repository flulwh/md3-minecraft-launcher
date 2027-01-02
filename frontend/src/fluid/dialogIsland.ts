import { createEffect, createSignal, onCleanup } from "solid-js";
import { animateSurface, liveOpacity, popIn, popOut, whenSettled } from "./compositor";

const PANEL = ".fk-dialog,.fk-command,.fk-menu,.fk-select__panel,.account-profile-panel,.dusk-pop";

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
    const panel = layer.matches(PANEL) ? layer : layer.querySelector(PANEL);
    // One fade per surface: a panel that is its own layer only runs the shrink.
    const shrink = panel ? popOut(panel, 0.02, 160) : undefined;
    const exit = panel === layer ? shrink : animateSurface(layer, { opacity: liveOpacity(layer, 1) }, { opacity: 0 }, "settle", 160, 0, "forwards");
    if (!exit) {
      retain(false);
      return;
    }
    let current = true;
    whenSettled(exit, () => { if (current) retain(false); });
    onCleanup(() => { current = false; exit.cancel(); shrink?.cancel(); });
  });
  return {
    ref: (el: HTMLElement) => { layer = el; },
    visible: () => open() || retained(),
  };
}

export function createDialogIslands() {
  return {
    bindings: {
      [PANEL]: (panel: HTMLElement) => {
        const small = panel.matches(".fk-menu,.fk-select__panel,.account-profile-panel,.dusk-pop");
        const animation = popIn(panel, small ? 0.02 : 0.03, small ? 220 : 320);
        return () => animation?.cancel();
      },
      ".fk-modal-layer__scrim,.fk-command-layer": (node: HTMLElement) => {
        // The command layer wraps its panel; dimming it less keeps the panel from fading twice.
        const from = node.classList.contains("fk-command-layer") ? 0.4 : 0;
        const animation = animateSurface(node, { opacity: from }, { opacity: 1 }, "glide", 220);
        return () => animation?.cancel();
      },
    },
  };
}
