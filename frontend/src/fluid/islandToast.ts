import { animateSurface } from "./compositor";

/** Keep the final text wrap throughout both phases, even for multi-line errors. */
export function toastMotion(node: HTMLElement, leaving = false): Animation | undefined {
  const rest = { opacity: 1, transform: "none" };
  return leaving
    ? animateSurface(node, rest, { opacity: 0, transform: "translate3d(0,-10px,0) scale(.97)" }, "settle", 175)
    : animateSurface(node, { opacity: 0.2, transform: "translate3d(0,-30px,0) scale(.93,.87)" }, rest, "lift", 435);
}
