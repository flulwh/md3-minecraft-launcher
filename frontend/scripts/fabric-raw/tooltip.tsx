"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Tooltips } from "@/lib/fabricui/tooltip-engine";
import "./tooltip.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type TooltipProviderProps = React.HTMLAttributes<HTMLDivElement> & {
  /** ms before the first tooltip shows (no flashing while the pointer passes over) */
  delay?: number;
  /** ms after one hides during which its neighbours still show at once */
  skip?: number;
  /** px between the tooltip and its trigger */
  gap?: number;
};

export type TooltipProviderHandle = {
  /** Hide the tooltip; `now` skips the fade (and ends the warm spell). */
  hide: (now?: boolean) => void;
};

/**
 * Tooltip. One shared tooltip for everything marked `data-tip` inside this
 * area; it's placed (and kept) inside the area, so wrap something roomy.
 * The library's restraint piece: no cloth, no goo.
 *  - the first one waits 500ms; once one is showing, its neighbours appear
 *    at once with no animation, and that stays true for 300ms after it hides
 *  - it grows out of its trigger (150ms, from 97% and 3px toward it) and
 *    leaves in 100ms, a plain fade; keyboard focus shows it at once, Escape hides it
 *
 * On a trigger: data-tip="Bold" (the text), data-keys="⌘ B" (a shortcut,
 * dimmed), data-side="bottom" (default top; flips if there's no room),
 * data-copy (a copy button: clicking copies its value, or the page's address,
 * and says "Copied" in place). Give triggers their own aria-label: the
 * tooltip is visual only.
 */
export const TooltipProvider = React.forwardRef<TooltipProviderHandle, TooltipProviderProps>(function TooltipProvider(
  { delay, skip, gap, className, style, children, ...props },
  ref,
) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<Tooltips | null>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => Tooltips.attach(root.current!, { delay, skip, gap }));
    engine.current = m.instance;
    return () => { engine.current = null; m.dispose(); };
    // the timings are read once
  }, []);
  React.useImperativeHandle(ref, () => ({ hide: (now?: boolean) => engine.current?.hide(now) }), []);
  return (
    <div ref={root} className={className} style={{ position: "relative", ...style }} {...props}>
      {children}
      <div className="fui fui-tooltip tip" data-state="closed" aria-hidden="true" />
    </div>
  );
});
