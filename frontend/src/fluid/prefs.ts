export function motionAllows(root: HTMLElement = document.documentElement): boolean {
  const mode = root.dataset.motion;
  if (mode === "reduced" || mode === "off") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
