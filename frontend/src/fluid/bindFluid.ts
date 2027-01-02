import { springCss, springs } from "@usefluid/motion";
import { bindScaleMotion } from "../motion/scaleMotion";
import { cancelSurfaces } from "./compositor";
import { createDialogIslands } from "./dialogIsland";
import { pillBindings } from "./flowPill";
import { observeFluidNodes } from "./observe";
import { createPageFlow } from "./pageFlow";
import { bindSpaceStage } from "./spaceStage";
import { bindSpringSwitch } from "./springSwitch";

function installTokens(): void {
  const root = document.documentElement;
  const snappy = springCss(springs.snappy);
  const soft = springCss(springs.soft);
  const bouncy = springCss(springs.bouncy);
  root.style.setProperty("--fluid-ease-snappy", snappy.easing);
  root.style.setProperty("--fluid-ease-soft", soft.easing);
  root.style.setProperty("--fluid-ease-bouncy", bouncy.easing);
  root.style.setProperty("--fluid-duration-snappy", `${snappy.duration}ms`);
  root.style.setProperty("--fluid-duration-soft", `${soft.duration}ms`);
  root.dataset.fluidReady = "on";
}

/** One Fluid runtime: springs, flowing pills, islands and morph-ready tokens. */
export function bindFluid(): () => void {
  installTokens();
  const stopPress = bindScaleMotion();
  const stopSpace = bindSpaceStage();
  const pages = createPageFlow();
  const dialogs = createDialogIslands();
  const stopNodes = observeFluidNodes({
    ...pillBindings,
    ...pages.bindings,
    ...dialogs.bindings,
    ".switch[role=switch]": bindSpringSwitch,
  });
  return () => {
    stopNodes();
    stopPress();
    stopSpace();
    pages.dispose();
    dialogs.dispose();
    cancelSurfaces();
    delete document.documentElement.dataset.fluidReady;
  };
}
