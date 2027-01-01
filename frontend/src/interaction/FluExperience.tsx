import { onCleanup, onMount } from "solid-js";
import { bindFluid } from "../fluid/bindFluid";

/**
 * Fluid interaction layer: spring press, flowing pills, island dialogs.
 * Material ripple stays off so motion reads as springs, not ink.
 */
export function FluExperience() {
  onMount(() => {
    const root = document.documentElement;
    root.dataset.fluReady = "on";
    root.dataset.fluCursor = "off";

    // Pointer and keyboard state live in the spring driver, not in persisted UI state.
    let stopFluid = bindFluid();
    const motionWatch = new MutationObserver(() => {
      stopFluid();
      stopFluid = bindFluid();
    });
    motionWatch.observe(root, { attributes: true, attributeFilter: ["data-motion"] });

    onCleanup(() => {
      motionWatch.disconnect();
      stopFluid();
      delete root.dataset.fluCursor;
      delete root.dataset.fluReady;
    });
  });
  return null;
}
