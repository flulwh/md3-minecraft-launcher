import { popIn, popOut } from "./compositor";

export function toastMotion(node: HTMLElement, leaving = false): Animation | undefined {
  return leaving ? popOut(node, 0.03, 160) : popIn(node, 0.03, 320);
}
