import { onCleanup, onMount } from "solid-js";
import { bindFluid } from "../fluid/bindFluid";

/** Overlay motion layer. Motion preferences are read on each animation. */
export function FluExperience() {
  onMount(() => {
    const root = document.documentElement;
    root.dataset.fluReady = "on";
    const stopFluid = bindFluid();
    onCleanup(() => {
      stopFluid();
      delete root.dataset.fluReady;
    });
  });
  return null;
}
