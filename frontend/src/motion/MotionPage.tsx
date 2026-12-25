import type { JSX } from "solid-js";

/** Route entry is owned by the CSS motion contract ([data-motion-page]).
 *  Keeping a single animation source avoids double-animating the page and
 *  ensures app/OS reduced-motion preferences are respected in one place. */
export function MotionPage(props: { children: JSX.Element }) {
  return <div data-motion-page="">{props.children}</div>;
}
