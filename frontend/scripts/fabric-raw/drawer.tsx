"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Drawer as Engine } from "@/lib/fabricui/drawer-engine";
import "./drawer.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type DrawerHandle = { open: () => void; close: () => void; snapTo: (stop: number) => void };

export type DrawerProps = {
  /** What's in it. */
  children: React.ReactNode;
  /** Its name, for screen readers. */
  label: string;
  /** Modal: open (controlled). It opens over a scrim; drag or flick it down to close. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Instead of modal: always there, resting at one of several heights (px of
   * it showing, lowest first; "max" is all of it). Drag between them, or press
   * the handle for the next one.
   */
  stops?: (number | "max")[];
  /** Which stop it starts at. */
  start?: number;
  /** Called when it settles at another stop. */
  onStopChange?: (stop: number) => void;
  /** How wide it is, centred (px or any CSS length; all the width by default). */
  width?: number | string;
  className?: string;
};

/**
 * Drawer. A sheet from the bottom edge of the area it sits in (its nearest
 * positioned ancestor) that you drag, flick and snap. It follows the finger
 * 1:1, rubber-bands past its ends, and settles on a spring at the stop the
 * throw points to. A modal one opens as a length of cloth pulled up from the
 * bottom; the grab handle stretches with its speed and springs back. Escape
 * closes a modal one.
 */
export const Drawer = React.forwardRef<DrawerHandle, DrawerProps>(function Drawer(
  { children, label, open, onOpenChange, stops, start = 0, onStopChange, width, className },
  ref,
) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<Engine | null>(null);
  const modal = !stops;
  const cbs = React.useRef({ onOpenChange, onStopChange });
  // opening/closing because `open` changed: not the user, so nobody's told (closing ends after its spring)
  const fromProp = React.useRef({ open: false, close: false });
  useIsoLayoutEffect(() => { cbs.current = { onOpenChange, onStopChange }; });

  useIsoLayoutEffect(() => {
    const m = mount(() => new Engine(root.current!, {
      stops: stops ?? null,
      start,
      onChange: i => cbs.current.onStopChange?.(i),
      onOpen: () => { if (!fromProp.current.open) cbs.current.onOpenChange?.(true); },
      onClose: () => { if (fromProp.current.close) { fromProp.current.close = false; return; } cbs.current.onOpenChange?.(false); },
    }));
    engine.current = m.instance;
    return () => { engine.current = null; m.dispose(); };
    // set up once: the stops are read when it starts
  }, []);

  // controlled
  React.useEffect(() => {
    const d = engine.current;
    if (!d || !modal || open === undefined || open === d.isOpen) return;
    if (open) { fromProp.current.open = true; try { d.open(); } finally { fromProp.current.open = false; } fromProp.current.close = false; }
    else { fromProp.current.close = true; d.close(); }
  }, [open, modal]);

  React.useImperativeHandle(ref, () => ({
    open: () => engine.current?.open(),
    close: () => engine.current?.close(),
    snapTo: i => engine.current?.snapTo(i),
  }), []);

  const w = typeof width === "number" ? `${width}px` : width;
  return (
    <div ref={root} className={["fui fui-drawer drawer", className].filter(Boolean).join(" ")} data-modal={modal ? "" : undefined} style={w ? ({ "--drawer-w": w } as React.CSSProperties) : undefined}>
      <div className="drawer__scrim" />
      {modal && <div className="cloth drawer__cloth" aria-hidden="true"><canvas /></div>}
      <div className="drawer__sheet" role={modal ? "dialog" : "region"} aria-modal={modal ? true : undefined} aria-label={label} tabIndex={-1}>
        <button className="drawer__handle" type="button" aria-label={modal ? "Close" : "Change height"} />
        <div className="drawer__content">{children}</div>
      </div>
    </div>
  );
});
