import { motionAllows, motionDuration, popStyle, type PopStyle } from "./prefs";

export const EASE_FALLBACK = "cubic-bezier(0.32, 0.72, 0, 1)";
/** Critically damped spring sampled as a CSS linear() curve; never exceeds 1. */
export const SPRING_EASE = "linear(0 0%, 0.031 3%, 0.103 6%, 0.228 10%, 0.391 15%, 0.537 20%, 0.657 25%, 0.751 30%, 0.874 40%, 0.939 50%, 0.971 60%, 0.991 75%, 1 100%)";
let resolvedEase: string | undefined;
export const springEase = (): string => (resolvedEase ??= globalThis.CSS?.supports?.("transition-timing-function", SPRING_EASE) ? SPRING_EASE : EASE_FALLBACK);
const ease = springEase;
const live = new Set<Animation>();
const exited = new WeakSet<Element>();

/** True when a component already played its own exit on this node. */
export const hasExited = (node: Element): boolean => exited.has(node);
function markExited(node: Element, animation: Animation): void {
  exited.add(node);
  animation.finished?.catch(() => exited.delete(node));
}

function track(animation: Animation): Animation {
  live.add(animation);
  const release = () => { live.delete(animation); };
  // Callers may assign onfinish, so listen instead of owning the handler.
  animation.addEventListener?.("finish", release);
  animation.addEventListener?.("cancel", release);
  return animation;
}

/** Runs `done` exactly once, whether the animation ends, is cancelled, or never reports back. */
export function whenSettled(animation: Animation | undefined, done: () => void): void {
  if (!animation) { done(); return; }
  const timing = animation.effect?.getComputedTiming?.();
  const limit = Number(timing?.endTime ?? 0);
  let settled = false;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    window.clearTimeout(guard);
    done();
  };
  const guard = window.setTimeout(finish, (Number.isFinite(limit) ? limit : 0) + 120);
  animation.finished?.then(finish, finish);
}

/** Opacity currently on screen, so an interrupted transition continues from there. */
export function liveOpacity(node: Element, fallback: number): number {
  const running = node.getAnimations?.().some((a) => a.playState === "running" && !("animationName" in a) && !("transitionProperty" in a));
  if (!running) return fallback;
  const value = Number.parseFloat(getComputedStyle(node).opacity);
  return Number.isFinite(value) ? value : fallback;
}

export function animateSurface(
  node: Element,
  from: Keyframe,
  to: Keyframe,
  _curve: string,
  duration: number,
  delay = 0,
  fill: FillMode = "backwards",
): Animation | undefined {
  if (!motionAllows() || !node.animate || !node.isConnected) return;
  const animation = track(node.animate([from, to], { duration: motionDuration(duration), easing: ease(), delay, fill }));
  if (fill === "forwards" && Number(to.opacity) === 0) markExited(node, animation);
  return animation;
}

const MAX_DEPTH = 0.03;
const clampDepth = (depth: number): number => Math.min(MAX_DEPTH, Math.max(0, depth));
const scale = (depth: number): string => `scale(${+(1 - depth).toFixed(3)})`;

/** `depth` is how far below 1 the surface starts. Only transform and opacity change, with no overshoot. */
export function popInFrames(style: PopStyle, depth = 0.03, from = 0): Keyframe[] {
  if (style === "fade") return [{ opacity: from }, { opacity: 1 }];
  const d = clampDepth(depth);
  if (style === "pop") return [{ opacity: from, transform: scale(d) }, { opacity: 1, transform: "scale(1)" }];
  return [
    { opacity: from, transform: `translateY(${+(d * 200).toFixed(1)}px) ${scale(d / 2)}` },
    { opacity: 1, transform: "translateY(0px) scale(1)" },
  ];
}

export function popOutFrames(style: PopStyle, depth = 0.02): Keyframe[] {
  if (style === "fade") return [{ opacity: 1 }, { opacity: 0 }];
  const d = clampDepth(depth) / 2;
  if (style === "pop") return [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: scale(d) }];
  return [
    { opacity: 1, transform: "translateY(0px) scale(1)" },
    { opacity: 0, transform: `translateY(${+(d * 200).toFixed(1)}px) ${scale(d)}` },
  ];
}

export function popIn(node: Element, depth = 0.03, duration = 280, from = 0): Animation | undefined {
  if (!motionAllows() || !node.animate || !node.isConnected) return;
  return track(node.animate(popInFrames(popStyle(), depth, from), {
    duration: motionDuration(duration),
    easing: ease(),
    fill: "backwards",
  }));
}

let foldExit: ((node: Element, duration: number) => Animation | undefined) | undefined;
/** Lets blocks that opened by growing also close by shrinking. */
export function setFoldExit(handler: typeof foldExit): void { foldExit = handler; }

export function popOut(node: Element, depth = 0.02, duration = 150): Animation | undefined {
  if (!motionAllows() || !node.animate || !node.isConnected) return;
  const folded = foldExit?.(node, Math.max(duration, 220));
  if (folded) { markExited(node, folded); return folded; }
  const frames = popOutFrames(popStyle(), depth);
  frames[0] = { ...frames[0], opacity: liveOpacity(node, 1) };
  const animation = track(node.animate(frames, {
    duration: motionDuration(duration),
    easing: ease(),
    fill: "forwards",
  }));
  markExited(node, animation);
  return animation;
}

export function cancelSurfaces(): void {
  for (const animation of live) animation.cancel();
  live.clear();
}
