/**
 * Adapted from Magic UI's AnimatedListItem:
 * https://github.com/magicuidesign/magicui/blob/1675105373fda92091ead415113de76af5482c91/apps/www/registry/magicui/animated-list.tsx
 * MIT license, Copyright (c) Magic UI. See frontend/MAGIC_UI_LICENSE.txt.
 */
import { onCleanup, onMount, type JSX } from "solid-js";
import { popIn } from "../../fluid/compositor";

export function AnimatedListItem(props: { children: JSX.Element }) {
  let el: HTMLDivElement | undefined;
  onMount(() => {
    const animation = el && popIn(el, 0.02, 280);
    onCleanup(() => animation?.cancel());
  });
  return <div ref={el} data-motion-owned="" style={{ width: "100%" }}>{props.children}</div>;
}
