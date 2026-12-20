"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { ClothDrop } from "@/lib/fabricui/cloth-drop";
import { start } from "@/lib/fabricui/skeleton-engine";
import "./skeleton.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");
const len = (v: number | string | undefined) => (typeof v === "number" ? `${v}px` : v);

export type SkeletonProps = Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> & {
  /** "line" (text, 10px tall), "circle" (avatars) or "block" (anything else: set height). */
  shape?: "line" | "circle" | "block";
  /** Its width (px, or any CSS length like "64%"). 100% by default; a circle's height follows it. */
  width?: number | string;
  /** Its height (blocks). */
  height?: number | string;
};

/**
 * A placeholder shape. A band of 1-bit dither dots glints across it, in page
 * space, so one band passes over every shape in the same Loadable together.
 */
export function Skeleton({ shape = "line", width, height, className, style, ...props }: SkeletonProps) {
  useIsoLayoutEffect(() => start(), []);
  const vars: Record<string, string> = {};
  if (width !== undefined) vars["--w"] = len(width)!;
  if (height !== undefined) vars["--h"] = len(height)!;
  return <span className={cx("fui fui-skeleton skeleton", `skeleton--${shape}`, className)} style={{ ...vars, ...style } as React.CSSProperties} {...props} />;
}

export type LoadableProps = Omit<React.HTMLAttributes<HTMLDivElement>, "children"> & {
  /** While true the placeholders show; when it turns false the content fades in over them as they fade out. */
  loading: boolean;
  /** The placeholders: Skeleton shapes laid out like the content. */
  skeleton: React.ReactNode;
  /** The real thing. */
  children: React.ReactNode;
  /**
   * Instead of the glint, the whole card ripples as cloth while it loads, and
   * settles flat before the content comes in. (Falls back to the glint
   * without WebGL or with reduced motion.)
   */
  fabric?: boolean;
  /** Fabric: stop its motion (while it's off screen, say); the placeholders stay. */
  paused?: boolean;
  /** Classes for the placeholders' and the content's wrappers (to lay them out the same). */
  skeletonClassName?: string;
  contentClassName?: string;
};

/** Something that loads: its placeholders, then its content, in the same place. */
export function Loadable({ loading, skeleton, children, fabric = false, paused = false, className, skeletonClassName, contentClassName, ...props }: LoadableProps) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const box = React.useRef<HTMLDivElement>(null);
  const veil = React.useRef<ClothDrop | null>(null);
  const [first] = React.useState(loading);

  // the fabric: the card is the cloth's body
  useIsoLayoutEffect(() => {
    if (!fabric) return;
    const card = box.current!, w = wrap.current!;
    const m = mount(() => {
      const v = new ClothDrop({ root: w, body: card, inner: card, stage: w.querySelector(":scope > .cloth"), canvas: w.querySelector(":scope > .cloth canvas"), tuck: 0, onHidden: undefined });
      if (!v.gl || v.reduce.matches) return null;     // the dither glint stands in
      card.setAttribute("data-fabric", "");
      v.prerender();
      return v;
    });
    veil.current = m.instance;
    return () => { const v = veil.current; if (v) { v.onRest = null; v.billow(false); v.cut(); } veil.current = null; m.dispose(); };
  }, [fabric]);

  // loading → loaded (the fabric settles flat first)
  useIsoLayoutEffect(() => {
    const card = box.current!, v = veil.current;
    const loaded = () => { card.removeAttribute("data-loading"); card.removeAttribute("aria-busy"); };
    if (paused) { if (v) { v.onRest = null; v.billow(false); v.cut(); } return; }
    if (loading) {
      if (v) { v.onRest = null; v.cut(); }   // a replay mid-settle starts clean
      card.setAttribute("data-loading", "");
      card.setAttribute("aria-busy", "true");
      v?.billow(true);
    } else if (v?.voicing) { v.onRest = loaded; v.billow(false); }
    else { v?.billow(false); loaded(); }
  }, [loading, paused, fabric]);

  const card = (
    <div ref={box} className={cx("fui-skeleton loadable", className)} data-loading={first ? "" : undefined} aria-busy={first || undefined} {...props}>
      <div className={cx("loadable__skeleton", skeletonClassName)} aria-hidden="true">{skeleton}</div>
      <div className={cx("loadable__content", contentClassName)}>{children}</div>
    </div>
  );
  if (!fabric) return card;
  return (
    <div ref={wrap} className="fui-skeleton loadable-fabric">
      <div className="cloth" aria-hidden="true"><canvas /></div>
      {card}
    </div>
  );
}
