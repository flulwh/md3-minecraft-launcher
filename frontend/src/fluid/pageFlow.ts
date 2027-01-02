import { liveOpacity, popIn, popOut } from "./compositor";
import { motionAllows, motionDuration } from "./prefs";

const LEAVE_MS = 120;

/** One short, soft transition for the whole page; cards inside it do not animate separately. */
export function enterPage(node: HTMLElement, revisit: boolean): () => void {
  const host = node.closest<HTMLElement>(".keep-alive-page") ?? node;
  unpin(host);
  if (!motionAllows()) return () => undefined;
  const from = liveOpacity(host, 0);
  for (const running of host.getAnimations?.() ?? []) running.cancel();
  const animation = popIn(host, revisit ? 0.024 : 0.03, 300, from);
  return () => {
    // Keep the current opacity readable for the exit that follows in the same tick.
    if (animation?.playState === "running") {
      const opacity = liveOpacity(host, 1);
      interrupted.set(host, opacity);
    }
    animation?.cancel();
  };
}

const interrupted = new WeakMap<Element, number>();

export function leavePage(node: HTMLElement): Animation | undefined {
  const from = interrupted.get(node);
  interrupted.delete(node);
  const animation = popOut(node, 0.016, LEAVE_MS);
  if (animation && from !== undefined && from < 1) {
    const effect = animation.effect as KeyframeEffect | null;
    const frames = effect?.getKeyframes?.();
    if (frames?.[0]) {
      frames[0].opacity = from;
      effect!.setKeyframes(frames);
    }
  }
  return animation;
}

export function leaveDuration(): number {
  return motionAllows() ? motionDuration(LEAVE_MS) : 0;
}

function unpin(host: HTMLElement): void {
  if (host.style?.getPropertyValue("--leave-shift")) host.style.removeProperty("--leave-shift");
}

/** The shared scroller jumps on navigation; hold the outgoing page where the eye last saw it. */
export function pinLeavingPage(scroller: HTMLElement, shift: number): void {
  const host = scroller.querySelector<HTMLElement>(".keep-alive-page[data-page-leaving]");
  if (!host) return;
  if (Math.abs(shift) < 1) unpin(host);
  else host.style.setProperty("--leave-shift", `${shift}px`);
}
