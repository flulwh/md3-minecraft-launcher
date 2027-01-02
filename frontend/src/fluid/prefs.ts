export type PopStyle = "smooth" | "pop" | "fade";

export function motionAllows(root: HTMLElement = document.documentElement): boolean {
  const mode = root.dataset.motion;
  if (mode === "reduced" || mode === "off") return false;
  if (root.dataset.pzAnim === "off") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function popStyle(root: HTMLElement = document.documentElement): PopStyle {
  const style = root.dataset.pzAnim;
  return style === "pop" || style === "fade" ? style : "smooth";
}

/** `--pz-anim-speed` is a playback speed, matching personalize.css: 2 halves durations. */
export function motionDuration(ms: number, root: HTMLElement = document.documentElement): number {
  const raw = root.style.getPropertyValue("--pz-anim-speed") || getComputedStyle(root).getPropertyValue("--pz-anim-speed");
  const factor = Number.parseFloat(raw);
  const scale = Number.isFinite(factor) && factor > 0 ? Math.min(3, Math.max(0.25, factor)) : 1;
  return Math.round(ms / scale);
}
