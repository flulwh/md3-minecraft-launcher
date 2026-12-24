import { Show, createUniqueId } from "solid-js";
import { cx } from "../fabrickit";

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
  return (
    <span
      class={cx("fk-cover", `fk-cover--${props.size ?? "md"}`, props.class)}
      style={{ "--cover-hue": String(hue()) }}
      aria-hidden="true"
    >
      <Show
        when={props.iconPath}
        fallback={
        <svg viewBox="0 0 120 120" role="presentation">
        <defs>
          <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color={`hsl(${hue()} 30% 86%)`} />
            <stop offset="1" stop-color={`hsl(${(hue() + 42) % 360} 26% 65%)`} />
          </linearGradient>
          <linearGradient id={`${id}-top`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color={`hsl(${hue()} 22% 42%)`} />
            <stop offset="1" stop-color={`hsl(${hue()} 18% 30%)`} />
          </linearGradient>
        </defs>
        <rect width="120" height="120" fill={`url(#${id}-bg)`} />
        <g fill="none" stroke={`hsl(${hue()} 24% 30% / .18)`} stroke-width="1.2">
          <path d="M-10 92 38 44l30 30 58-58" />
          <path d="M-10 110 38 62l30 30 58-58" />
          <path d="M18 130 66 82l24 24 46-46" />
        </g>
        <g transform="translate(43 35)">
          <path d="m17 0 17 10v20L17 40 0 30V10Z" fill={`url(#${id}-top)`} />
          <path d="M17 0v40" stroke={`hsl(${hue()} 18% 18% / .3)`} stroke-width="1.1" />
          <path d="M0 10l17 10 17-10" fill="none" stroke={`hsl(${hue()} 18% 18% / .26)`} stroke-width="1.1" />
          <path d="m8 15 17 10v8L8 23Z" fill="hsl(0 0% 100% / .14)" />
        </g>
        </svg>
        }
      >
        <img class="fk-cover__img" src={props.iconPath!.startsWith("file:") ? props.iconPath! : `file:///${props.iconPath!.replace(/\\/g, "/").replace(/^([A-Za-z]:)/, "$1")}`} alt="" draggable={false} />
      </Show>
    </span>
  );
}
