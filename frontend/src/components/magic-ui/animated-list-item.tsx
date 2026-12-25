/**
 * Adapted from Magic UI's AnimatedListItem:
 * https://github.com/magicuidesign/magicui/blob/1675105373fda92091ead415113de76af5482c91/apps/www/registry/magicui/animated-list.tsx
 * MIT license, Copyright (c) Magic UI. See frontend/MAGIC_UI_LICENSE.txt.
 * The Tailwind classes were removed and reduced-motion support was added.
 */
import { onMount, type JSX } from "solid-js";
import { motionTokens, useMotionPreferences } from "../../motion";

export function AnimatedListItem(props: { children: JSX.Element }) {
  const prefs = useMotionPreferences();
  let el: HTMLDivElement | undefined;

  onMount(() => {
    if (!el || prefs.reduce) return;
    el.animate(
      [
        { transform: prefs.effective === "full" ? "translateY(4px)" : "none", opacity: 0 },
        { transform: "none", opacity: 1 },
      ],
      {
        duration: motionTokens.duration.slow * 1000,
        easing: `cubic-bezier(${motionTokens.easing.enter.join(", ")})`,
        fill: "both",
      },
    );
  });

  return (
    <div ref={el} style={{ width: "100%" }}>
      {props.children}
    </div>
  );
}