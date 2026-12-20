"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Popover as PopoverEngine } from "@/lib/fabricui/popover-engine";
import { Button } from "@/components/fabricui/button";
import "./popover.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type PopoverProps = {
  /** What the bar shows, left of the trigger: a file's icon and name, say. */
  bar: React.ReactNode;
  /** The trigger button's text. */
  trigger: React.ReactNode;
  /** The panel's name, for screen readers ("Share Q3 report"). */
  label: string;
  /** What's in the panel. */
  children: React.ReactNode;
  /** Open (controlled). Leave out to let the trigger toggle it. */
  open?: boolean;
  /** Called when it opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /** Called once it has finished closing: reset what's in it here, out of sight. */
  onHidden?: () => void;
  className?: string;
  style?: React.CSSProperties;
};

/**
 * Popover. A small task in a panel that hangs from behind its bar: it drops
 * as cloth and collapses plainly. Non-modal: Escape, a click outside or
 * tabbing away closes it. Opened from the keyboard, focus moves to its first
 * control. 320px wide; set width in style or className to change it.
 */
export function Popover({ bar, trigger, label, children, open, onOpenChange, onHidden, className, style }: PopoverProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<PopoverEngine | null>(null);
  const id = React.useId();
  const cbs = React.useRef({ onOpenChange, onHidden });
  const fromProp = React.useRef(false);   // opening/closing because `open` changed: not the user, so nobody's told
  useIsoLayoutEffect(() => { cbs.current = { onOpenChange, onHidden }; });

  useIsoLayoutEffect(() => {
    const m = mount(() => new PopoverEngine(root.current!, {
      onOpenChange: o => { if (!fromProp.current) cbs.current.onOpenChange?.(o); },
      onHidden: () => cbs.current.onHidden?.(),
    }));
    engine.current = m.instance;
    return () => { engine.current = null; m.dispose(); };
  }, []);

  // controlled
  React.useEffect(() => {
    const p = engine.current;
    if (!p || open === undefined || open === p.isOpen) return;
    fromProp.current = true;
    try { if (open) p.open(); else p.close(false); } finally { fromProp.current = false; }
  }, [open]);

  return (
    <div ref={root} className={["fui fui-popover pop", className].filter(Boolean).join(" ")} style={style}>
      <div className="pop__panel">
        <div className="pop__bar">
          {bar}
          <Button variant="primary" className="pop__trigger" aria-haspopup="dialog" aria-expanded="false" aria-controls={id}>{trigger}</Button>
        </div>
        <div className="cloth pop__cloth" aria-hidden="true"><canvas /></div>
        <div className="pop__body" id={id} role="dialog" aria-label={label}>
          <div className="pop__inner" inert>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
