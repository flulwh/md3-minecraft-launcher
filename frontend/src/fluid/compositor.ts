import { springCss, springs } from "@usefluid/motion";
import { motionAllows } from "./prefs";

// Sample each spring once. Finite entrances run on the browser animation timeline;
// only gestures that can change target mid-flight need the live Fluid ticker.
const curves = {
  glide: springCss({ w: 23, z: 0.93 }),
  lift: springCss({ w: 26, z: 0.78 }),
  snap: springCss(springs.snappy),
  settle: springCss({ w: 34, z: 0.98 }),
};
const live = new Set<Animation>();

export function animateSurface(
  node: Element,
  from: Keyframe,
  to: Keyframe,
  curve: keyof typeof curves,
  duration: number,
  delay = 0,
  fill: FillMode = "backwards",
): Animation | undefined {
  if (!motionAllows() || !node.animate || !node.isConnected) return;
  const full = document.documentElement.dataset.motion === "full";
  const animation = node.animate([from, to], {
    duration: full ? duration : duration * 0.8,
    easing: curves[curve].easing,
    delay: full ? delay : delay * 0.5,
    fill,
  });
  live.add(animation);
  const release = () => { live.delete(animation); };
  animation.onfinish = release;
  animation.oncancel = release;
  return animation;
}

/** Multi-stop entrance. Each stop keeps its own curve so the path is not a straight ease. */
export function animatePlay(
  node: Element,
  keyframes: Keyframe[],
  duration: number,
): Animation | undefined {
  if (!motionAllows() || !node.animate || !node.isConnected || keyframes.length < 2) return;
  const full = document.documentElement.dataset.motion === "full";
  const animation = node.animate(keyframes, {
    duration: full ? duration : duration * 0.78,
    fill: "backwards",
  });
  live.add(animation);
  const release = () => { live.delete(animation); };
  animation.onfinish = release;
  animation.oncancel = release;
  return animation;
}

export function cancelSurfaces(): void {
  for (const animation of live) animation.cancel();
  live.clear();
}

export function rise(node: HTMLElement, distance: number, delay = 0): Animation | undefined {
  const depth = Math.abs(distance) >= 14 ? 0.964 : 0.982;
  return animateSurface(node,
    { opacity: 0.42, translate: `0 ${distance}px`, scale: String(depth) },
    { opacity: 1, translate: "0 0", scale: "1" }, "glide", 430, delay);
}
