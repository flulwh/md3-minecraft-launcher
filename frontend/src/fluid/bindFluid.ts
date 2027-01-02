import { cancelSurfaces } from "./compositor";
import { createDialogIslands } from "./dialogIsland";
import { observeFluidNodes } from "./observe";
import { bindReveal } from "./reveal";

/** Overlay pop-in is the only runtime binding; hover and press live in CSS. */
export function bindFluid(): () => void {
  document.documentElement.dataset.fluidReady = "on";
  const stopNodes = observeFluidNodes(createDialogIslands().bindings);
  const stopReveal = bindReveal();
  return () => {
    stopNodes();
    stopReveal();
    cancelSurfaces();
    delete document.documentElement.dataset.fluidReady;
  };
}
