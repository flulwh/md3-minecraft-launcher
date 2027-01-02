import { Show, children, createEffect, createSignal, createUniqueId, onCleanup, untrack, type JSX } from "solid-js";
import { cx } from "../fabrickit";
import { popOut } from "../fluid/compositor";

/**
 * Like <Show>, but lets its single child element fade out before unmounting.
 * Entrance motion comes from the shared reveal observer.
 */
export function FadeShow(props: { when: unknown; children: JSX.Element }): JSX.Element {
  const [mounted, setMounted] = createSignal(Boolean(untrack(() => props.when)));
  let node: Element | undefined;
  let exit: Animation | undefined;
  const stop = (): void => {
    if (!exit) return;
    exit.onfinish = null;
    exit.cancel();
    exit = undefined;
    node?.removeAttribute("inert");
  };
  createEffect(() => {
    const on = Boolean(props.when);
    stop();
    if (on) { setMounted(true); return; }
    if (!untrack(mounted)) return;
    exit = node ? popOut(node, 0.02, 160) : undefined;
    if (!exit || !node) { setMounted(false); return; }
    node.setAttribute("inert", "");
    exit.onfinish = () => { exit = undefined; setMounted(false); };
  });
  onCleanup(stop);
  return (
    <Show when={mounted()}>
      {(() => {
        const child = children(() => props.children)();
        node = child instanceof Element ? child : undefined;
        return child;
      })()}
    </Show>
  );
}

/** Keeps a lazily mounted dialog alive after its first opening so it can animate out. */
export function openedOnce(open: () => boolean): () => boolean {
  const [seen, setSeen] = createSignal(untrack(open));
  createEffect(() => { if (open()) setSeen(true); });
  return () => seen() || open();
}

/**
 * A generated cover for an instance. The launcher has no user cover field, so
 * this is deliberately abstract block art (not a fake screenshot): a stable
 * hue derived from the instance name, an isometric motif, and the loader mark.
 */
export function InstanceCover(props: {
  name: string;
  loader?: string;
  /** User-chosen icon: absolute path or file URL; when set it replaces the generated art. */
  iconPath?: string | null;
  size?: "sm" | "md" | "lg" | "hero";
  class?: string;
}): import("solid-js").JSX.Element {
  const id = createUniqueId().replace(/[^a-zA-Z0-9]/g, "");
  const hue = () => {
    let hash = 17;
    for (const char of props.name) hash = (hash * 31 + char.codePointAt(0)!) % 360;
    return hash;
  };
  const [broken, setBroken] = createSignal<string | null>(null);
  return (
    <span
      class={cx("fk-cover", `fk-cover--${props.size ?? "md"}`, props.class)}
      style={{ "--cover-hue": String(hue()) }}
      aria-hidden="true"
    >
      <Show
        when={props.iconPath !== broken() ? props.iconPath : null}
        fallback={
        <svg viewBox="0 0 120 120" role="presentation">
        <defs>
          <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color={`hsl(${hue()} 34% 90%)`} />
            <stop offset="1" stop-color={`hsl(${(hue() + 24) % 360} 28% 78%)`} />
          </linearGradient>
          <linearGradient id={`${id}-top`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color={`hsl(${hue()} 22% 42%)`} />
            <stop offset="1" stop-color={`hsl(${hue()} 18% 30%)`} />
          </linearGradient>
        </defs>
        <rect width="120" height="120" fill={`url(#${id}-bg)`} />
        <g transform="translate(34.5 30) scale(1.5)" stroke-linejoin="round" stroke-width="2">
          <path d="m17 0 17 10-17 10L0 10Z" fill={`hsl(${hue()} 26% 52%)`} stroke={`hsl(${hue()} 26% 52%)`} />
          <path d="M0 10l17 10v20L0 30Z" fill={`hsl(${hue()} 24% 40%)`} stroke={`hsl(${hue()} 24% 40%)`} />
          <path d="M34 10 17 20v20l17-10Z" fill={`url(#${id}-top)`} stroke={`hsl(${hue()} 20% 32%)`} />
        </g>
        </svg>
        }
      >
        <img class="fk-cover__img" src={props.iconPath!.startsWith("file:") ? props.iconPath! : `file:///${props.iconPath!.replace(/\\/g, "/").replace(/^([A-Za-z]:)/, "$1")}`} alt="" draggable={false} onError={() => setBroken(props.iconPath ?? null)} />
      </Show>
    </span>
  );
}
