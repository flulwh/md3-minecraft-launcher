"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { setCount, popTag, removeTag } from "@/lib/fabricui/badge-engine";
import "./badge.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  /** neutral grey (default), white, green, red, or just a ring */
  variant?: "default" | "solid" | "success" | "danger" | "outline";
  /** 22px (default) or 18px */
  size?: "md" | "sm";
  /** a status dot, in the badge's own colour */
  dot?: boolean;
  /** something in progress: the dot breathes (implies `dot`) */
  busy?: boolean;
};

/**
 * Badge. A small label for status, counts and tags. No effects: badges are
 * small and everywhere, so they only use plain, clean motion.
 * Put an `<svg className="icon">` first in it for a mark.
 */
export function Badge({ variant = "default", size = "md", dot, busy, className, ...props }: BadgeProps) {
  return (
    <span
      className={cx("fui fui-badge badge", size === "sm" && "badge--sm", variant !== "default" && `badge--${variant}`, (dot || busy) && "badge--dot", busy && "badge--busy", className)}
      {...props}
    />
  );
}

export type BadgeCountProps = React.HTMLAttributes<HTMLSpanElement> & {
  /** The number. At 0 the badge springs away; past 99 it shows 99+. */
  count: number;
  /** what it sits on: an icon button, say (give that button the full label, like "Inbox, 12 unread") */
  children: React.ReactNode;
};

/**
 * A count on an icon button. When the number changes it rolls (the old one
 * rises out, the new one rises in); it springs out at zero and back in from zero.
 */
export function BadgeCount({ count, children, className, ...props }: BadgeCountProps) {
  const el = React.useRef<HTMLSpanElement>(null);
  // first paint shows the starting number; after that the engine owns what's
  // inside (these props never change, so React never touches them again)
  const [first] = React.useState(count);
  const [html] = React.useState(() => ({ __html: first > 0 ? `<span>${first > 99 ? "99+" : first}</span>` : "" }));
  useIsoLayoutEffect(() => {
    const e = el.current!;
    if (e.dataset.n !== String(count)) setCount(e, count);
  }, [count]);
  return (
    <span className={cx("fui fui-badge badge-anchor", className)} {...props}>
      {children}
      <span ref={el} className="badge-count" aria-hidden="true" data-n={first} data-empty={first === 0 ? "" : undefined} dangerouslySetInnerHTML={html} />
    </span>
  );
}

const CLOSE = (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9991 19L5 5.00098" /><path d="M19 5L5.00092 18.999" /></svg>
);

export type TagProps = Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> & {
  /** the tag's text */
  children: React.ReactNode;
  /**
   * Called once the tag has shrunk away (its neighbours slide over to close
   * the gap): take it out of your list then.
   */
  onRemove?: () => void;
  /** the remove button's label; default "Remove <text>" */
  removeLabel?: string;
  /** pop in on mount, after this many ms (Reset brings tags back popping in, 35ms apart) */
  popDelay?: number;
};

/** A removable tag: a Badge with a close button inside. */
export function Tag({ children, onRemove, removeLabel, popDelay, className, ...props }: TagProps) {
  const el = React.useRef<HTMLSpanElement>(null);
  const removing = React.useRef(false);
  useIsoLayoutEffect(() => {
    const a = popTag(el.current!, popDelay ?? 0);
    return () => a?.cancel();
  }, []);
  return (
    <span ref={el} className={cx("fui fui-badge badge", className)} {...props}>
      {children}
      <button
        className="badge__remove"
        type="button"
        aria-label={removeLabel ?? `Remove ${typeof children === "string" ? children : ""}`.trim()}
        onClick={() => {
          if (removing.current) return;
          removing.current = true;
          removeTag(el.current!).then(() => {
            // the parent takes it out of its list now (drawn at once, so nothing flashes back)
            flushSync(() => onRemove?.());
            // still here (index keys gave this element to another tag, or it was kept):
            // undo the shrink so it shows again
            const t = el.current;
            removing.current = false;
            if (!t) return;
            t.getAnimations().forEach(a => a.cancel());
            t.style.pointerEvents = "";
          });
        }}
      >
        {CLOSE}
      </button>
    </span>
  );
}
