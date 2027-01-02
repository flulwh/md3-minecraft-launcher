import { animateSurface, setFoldExit, whenSettled } from "./compositor";
import { popStyle } from "./prefs";

/** Exit copies and height transitions for content that Solid removes synchronously. */

export const GHOST = "data-motion-ghost";
const EXIT_MS = 180;
const FOLD_MS = 300;
const MAX_GHOSTS = 6;
const MAX_GHOST_NODES = 400;
const MAX_SNAPSHOT = 500;

const live = new Map<HTMLElement, () => void>();

export const isGhost = (node: Node): boolean => node instanceof Element && node.hasAttribute(GHOST);

const STRIP = ["id", "name", "for", "role", "autofocus", "form", "tabindex", "contenteditable", "aria-live", "aria-modal", "aria-controls", "aria-labelledby", "aria-describedby", "aria-owns", "aria-activedescendant", "aria-busy", "data-testid", "data-page-active", "data-keep-alive-path", "data-motion-page"];

function sanitize(el: Element): void {
  for (const attr of STRIP) if (el.hasAttribute(attr)) el.removeAttribute(attr);
}

/** A visual-only copy: inert, hidden from assistive tech, and free of ids and live roles. */
export function makeGhost(source: HTMLElement): HTMLElement | null {
  if (live.size >= MAX_GHOSTS) return null;
  const originals = source.getElementsByTagName("*");
  if (originals.length > MAX_GHOST_NODES) return null;
  const ghost = source.cloneNode(true) as HTMLElement;
  const copies = [...ghost.getElementsByTagName("*")];
  copies.forEach((copy, i) => {
    const original = originals[i];
    if (copy instanceof HTMLInputElement && original instanceof HTMLInputElement) {
      if (copy.type !== "file") copy.value = original.value;
      copy.checked = original.checked;
    } else if (copy instanceof HTMLTextAreaElement && original instanceof HTMLTextAreaElement) copy.value = original.value;
    else if (copy instanceof HTMLSelectElement && original instanceof HTMLSelectElement) copy.selectedIndex = original.selectedIndex;
    sanitize(copy);
  });
  sanitize(ghost);
  ghost.querySelectorAll("iframe, video, audio, canvas, script, [data-motion-ghost]").forEach((el) => el.remove());
  ghost.setAttribute(GHOST, "");
  ghost.setAttribute("inert", "");
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.setProperty("pointer-events", "none", "important");
  return ghost;
}

function retire(ghost: HTMLElement, animation: Animation | undefined): void {
  const remove = (): void => {
    if (!live.delete(ghost)) return;
    ghost.remove();
  };
  live.set(ghost, remove);
  whenSettled(animation, remove);
}

export function clearGhosts(within?: Element): void {
  for (const [ghost, remove] of [...live]) if (!within || within.contains(ghost)) remove();
}

function pin(el: HTMLElement, prop: string, value: string): void {
  el.style.setProperty(prop, value, "important");
}

/** Fades a copy out at the place the original occupied, without taking layout space. */
export function fadeOut(source: HTMLElement, parent: HTMLElement, rect: DOMRect): boolean {
  if (rect.width < 2 || rect.height < 2) return false;
  const ghost = makeGhost(source);
  if (!ghost) return false;
  pin(ghost, "position", "absolute");
  pin(ghost, "box-sizing", "border-box");
  pin(ghost, "margin", "0");
  pin(ghost, "inset", "auto");
  pin(ghost, "left", "0px");
  pin(ghost, "top", "0px");
  pin(ghost, "width", `${rect.width}px`);
  pin(ghost, "height", `${rect.height}px`);
  pin(ghost, "min-width", "0");
  pin(ghost, "min-height", "0");
  pin(ghost, "max-width", "none");
  pin(ghost, "max-height", "none");
  pin(ghost, "grid-area", "auto");
  pin(ghost, "transform", "none");
  pin(ghost, "translate", "none");
  pin(ghost, "scale", "none");
  pin(ghost, "z-index", "3");
  parent.appendChild(ghost);
  const origin = ghost.getBoundingClientRect();
  pin(ghost, "left", `${rect.left - origin.left}px`);
  pin(ghost, "top", `${rect.top - origin.top}px`);
  const rest = Number.parseFloat(getComputedStyle(ghost).opacity);
  const from = Number.isFinite(rest) && rest > 0 ? rest : 1;
  const mode = popStyle();
  const frames: [Keyframe, Keyframe] = mode === "fade"
    ? [{ opacity: from }, { opacity: 0 }]
    : mode === "pop"
      ? [{ opacity: from, scale: "1" }, { opacity: 0, scale: "0.985" }]
      : [{ opacity: from, translate: "0 0" }, { opacity: 0, translate: "0 -3px" }];
  // Inline !important beats animations, so release the property being animated.
  ghost.style.removeProperty("translate");
  ghost.style.removeProperty("scale");
  retire(ghost, animateSurface(ghost, frames[0], frames[1], "settle", EXIT_MS, 0, "forwards"));
  return true;
}

const px = (value: string): number => Number.parseFloat(value) || 0;

/** True when children of `parent` stack vertically, so a height change moves what follows. */
export function isStack(parent: HTMLElement): boolean {
  const style = getComputedStyle(parent);
  if (style.display === "block" || style.display === "flow-root" || style.display === "list-item") return true;
  if (style.display.endsWith("flex")) return style.flexDirection === "column";
  if (style.display.endsWith("grid")) return style.gridTemplateColumns.trim().split(/\s+(?![^(]*\))/).length === 1;
  return false;
}

export function inFlow(style: CSSStyleDeclaration): boolean {
  return style.position !== "absolute" && style.position !== "fixed" && !/^(none|contents|inline)$/.test(style.display) && !style.display.startsWith("inline");
}

const folding = new WeakMap<Element, Animation>();

function runFold(el: HTMLElement, from: Keyframe, to: Keyframe, ms: number, fill: FillMode): Animation | undefined {
  folding.get(el)?.cancel();
  const animation = animateSurface(el, { ...from, overflow: "hidden", boxSizing: "border-box", minHeight: "0px", flexShrink: "0" }, { ...to, overflow: "hidden", boxSizing: "border-box", minHeight: "0px", flexShrink: "0" }, "glide", ms, 0, fill);
  if (animation) {
    folding.set(el, animation);
    whenSettled(animation, () => { if (folding.get(el) === animation) folding.delete(el); });
  }
  return animation;
}

function foldFrames(el: HTMLElement, parent: HTMLElement, height: number): [Keyframe, Keyframe] {
  const style = getComputedStyle(el);
  const gap = parent.childElementCount > 1 ? px(getComputedStyle(parent).rowGap) : 0;
  const closed: Keyframe = {
    height: "0px", opacity: 0, paddingTop: "0px", paddingBottom: "0px",
    borderTopWidth: "0px", borderBottomWidth: "0px",
    marginTop: `${-gap}px`, marginBottom: "0px",
  };
  const open: Keyframe = {
    height: `${height}px`, opacity: Number.parseFloat(style.opacity) || 1,
    paddingTop: style.paddingTop, paddingBottom: style.paddingBottom,
    borderTopWidth: style.borderTopWidth, borderBottomWidth: style.borderBottomWidth,
    marginTop: style.marginTop, marginBottom: style.marginBottom,
  };
  return [closed, open];
}

const expanded = new WeakSet<Element>();

setFoldExit((node, duration) => {
  if (!expanded.has(node) || !(node instanceof HTMLElement) || !node.parentElement || popStyle() === "fade") return undefined;
  const height = node.getBoundingClientRect().height;
  folding.get(node)?.cancel();
  const [closed, open] = foldFrames(node, node.parentElement, height);
  return runFold(node, open, closed, duration, "forwards");
});

export function expand(el: HTMLElement, parent: HTMLElement): boolean {
  if (popStyle() === "fade") return false;
  const height = el.getBoundingClientRect().height;
  if (height < 8) return false;
  expanded.add(el);
  const [closed, open] = foldFrames(el, parent, height);
  return Boolean(runFold(el, closed, open, FOLD_MS, "backwards"));
}

/** Collapses a copy in the original slot so following content slides up. */
export function collapse(source: HTMLElement, parent: HTMLElement, next: Node | null, height: number): boolean {
  if (popStyle() === "fade" || height < 8) return false;
  const ghost = makeGhost(source);
  if (!ghost) return false;
  parent.insertBefore(ghost, next && next.parentNode === parent ? next : null);
  const [closed, open] = foldFrames(ghost, parent, height);
  retire(ghost, runFold(ghost, open, closed, 240, "forwards"));
  return true;
}

/** Eases a container between two heights when several children change at once. */
export function resize(el: HTMLElement, from: number): boolean {
  if (popStyle() === "fade") return false;
  folding.get(el)?.cancel();
  const to = el.getBoundingClientRect().height;
  if (Math.abs(to - from) < 8) return false;
  return Boolean(runFold(el, { height: `${from}px` }, { height: `${to}px` }, FOLD_MS, "backwards"));
}

/** Native <details>: animate the height and defer the actual close until it ends. */
export function toggleDetails(details: HTMLDetailsElement): boolean {
  if (popStyle() === "fade") return false;
  const summary = details.querySelector<HTMLElement>(":scope > summary");
  if (!summary) return false;
  const start = details.getBoundingClientRect().height;
  const closing = details.open && !details.hasAttribute("data-motion-closing");
  folding.get(details)?.cancel();
  details.removeAttribute("data-motion-closing");
  if (!closing) {
    details.open = true;
    const end = details.getBoundingClientRect().height;
    runFold(details, { height: `${start}px` }, { height: `${end}px` }, FOLD_MS, "backwards");
    return true;
  }
  const style = getComputedStyle(details);
  const end = summary.getBoundingClientRect().height + px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth);
  details.setAttribute("data-motion-closing", "");
  const animation = runFold(details, { height: `${start}px` }, { height: `${end}px` }, 240, "forwards");
  whenSettled(animation, () => {
    if (!details.hasAttribute("data-motion-closing") || (folding.has(details) && folding.get(details) !== animation)) return;
    details.removeAttribute("data-motion-closing");
    details.open = false;
    animation?.cancel();
  });
  return true;
}

/** Geometry captured just before user input changes the DOM. */
export class LayoutSnapshot {
  private rects = new Map<Element, DOMRect>();
  at = 0;

  capture(roots: Element[]): void {
    this.rects.clear();
    this.at = performance.now();
    const queue = [...roots];
    const limit = window.innerHeight + 200;
    for (let i = 0; i < queue.length && this.rects.size < MAX_SNAPSHOT; i++) {
      const el = queue[i]!;
      if (this.rects.has(el) || isGhost(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom < -200 || rect.top > limit) continue;
      this.rects.set(el, rect);
      if (el.matches("button, .log-console, .system-log__console")) continue;
      for (const child of el.children) if (child instanceof HTMLElement) queue.push(child);
    }
  }

  get(el: Element): DOMRect | undefined {
    return performance.now() - this.at < 2500 ? this.rects.get(el) : undefined;
  }

  clear(): void {
    this.rects.clear();
    this.at = 0;
  }
}
