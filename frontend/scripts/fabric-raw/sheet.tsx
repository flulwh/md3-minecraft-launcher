"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Sheet as Engine } from "@/lib/fabricui/sheet-engine";
import { Button } from "@/components/fabricui/button";
import "./sheet.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** Why it closed: "save" (the form was submitted), the data-close of the button that closed it, or "dismiss" (Escape, the backdrop, ✕). */
export type SheetCloseReason = "save" | "cancel" | "dismiss" | (string & {});

export type SheetProps = {
  /** The button that opens it (one element, rendered as it is). */
  trigger: React.ReactElement;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** The fields. They sit in a <form>: submitting it saves and closes. */
  children: React.ReactNode;
  /** The buttons at the bottom. Mark a closing one with data-close="cancel"; a type="submit" one saves. Cancel and "Save changes" if left out. */
  footer?: React.ReactNode;
  /** Open (controlled). Leave out to let the trigger open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Called when it closes, with the reason. */
  onClose?: (reason: SheetCloseReason) => void;
  /** Called with the form's data when it's submitted. */
  onSave?: (data: FormData) => void;
  className?: string;
};

/**
 * Sheet. A modal side panel, inset from the edge of the area it sits in (its
 * nearest positioned ancestor). It's pulled in from the right like a length
 * of fabric and pushed back out plainly. Focus moves in and stays there (Tab
 * wraps); Escape, the backdrop, ✕ or Cancel close it; focus goes back to the trigger.
 */
export function Sheet({ trigger, title, description, children, footer, open, onOpenChange, onClose, onSave, className }: SheetProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const backdrop = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<Engine | null>(null);
  const id = React.useId();
  const cbs = React.useRef({ onOpenChange, onClose });
  const fromProp = React.useRef(false);   // opening/closing because `open` changed: not the user, so nobody's told
  useIsoLayoutEffect(() => { cbs.current = { onOpenChange, onClose }; });

  useIsoLayoutEffect(() => {
    // the trigger renders right before the backdrop
    const triggerEl = backdrop.current!.previousElementSibling as HTMLElement;
    const m = mount(() => new Engine(root.current!, {
      trigger: triggerEl,
      backdrop: backdrop.current!,
      onClose: reason => { if (fromProp.current) return; cbs.current.onClose?.(reason); cbs.current.onOpenChange?.(false); },
    }));
    const s = m.instance;
    // tell onOpenChange when the trigger opens it
    const o = s.open.bind(s);
    s.open = () => { const was = s.isOpen; o(); if (!was && s.isOpen && !fromProp.current) cbs.current.onOpenChange?.(true); };
    engine.current = s;
    return () => { engine.current = null; m.dispose(); };
  }, []);

  // controlled
  React.useEffect(() => {
    const s = engine.current;
    if (!s || open === undefined || open === s.isOpen) return;
    fromProp.current = true;
    try { if (open) s.open(); else s.close("dismiss"); } finally { fromProp.current = false; }
  }, [open]);

  return (
    <>
      {trigger}
      <div ref={backdrop} className="fui fui-sheet sheet-backdrop" data-state="closed" />
      <div ref={root} className={["fui fui-sheet sheet", className].filter(Boolean).join(" ")} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-desc` : undefined} tabIndex={-1}>
        <div className="cloth sheet__cloth" aria-hidden="true"><canvas /></div>
        <div className="sheet__body">
          <form className="sheet__inner" inert onSubmit={e => onSave?.(new FormData(e.currentTarget))}>
            <div className="sheet__head">
              <h2 className="sheet__title" id={`${id}-title`}>{title}</h2>
              {description && <p className="sheet__desc" id={`${id}-desc`}>{description}</p>}
              <button className="sheet__close" type="button" data-close="dismiss" aria-label="Close">
                <svg className="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9991 19L5 5.00098" /><path d="M19 5L5.00092 18.999" /></svg>
              </button>
            </div>
            <div className="sheet__form">{children}</div>
            <div className="sheet__foot">
              {footer ?? <><Button variant="ghost" data-close="cancel">Cancel</Button><Button variant="primary" type="submit">Save changes</Button></>}
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
