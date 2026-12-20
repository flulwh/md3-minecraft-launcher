"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Dialog as DialogEngine } from "@/lib/fabricui/dialog-engine";
import "./dialog.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** Why the dialog closed: the `data-close` of the button that closed it, or "dismiss" (Escape, the backdrop). */
export type DialogCloseReason = "cancel" | "confirm" | "dismiss" | (string & {});

export type DialogProps = {
  /** The button that opens it (one element, rendered as it is). */
  trigger: React.ReactElement;
  /** The heading. */
  title: React.ReactNode;
  /** The line under it. */
  description?: React.ReactNode;
  /**
   * The actions, right-aligned under the text. Mark each with `data-close`:
   * clicking it closes the dialog with that reason. The one marked
   * `data-close="cancel"` (the safe choice; required) gets focus when it opens.
   */
  children: React.ReactNode;
  /** Open (controlled). Leave out to let the trigger open it. */
  open?: boolean;
  /** Called when it opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /** Called when it closes, with the reason. */
  onClose?: (reason: DialogCloseReason) => void;
  className?: string;
};

/**
 * Dialog. A modal confirmation: the backdrop dims the area it sits in (its
 * nearest positioned ancestor) and the panel pops in from the centre with a
 * fabric ripple running round its edges, settling flat; it leaves with a
 * quick, quiet fade. Focus starts on the safe action and stays inside (Tab
 * wraps); Escape or a backdrop click closes; focus goes back to the trigger.
 */
export function Dialog({ trigger, title, description, children, open, onOpenChange, onClose, className }: DialogProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const backdrop = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<DialogEngine | null>(null);
  const id = React.useId();
  const cbs = React.useRef({ onOpenChange, onClose });
  const fromProp = React.useRef(false);   // opening/closing because `open` changed: not the user, so nobody's told
  useIsoLayoutEffect(() => { cbs.current = { onOpenChange, onClose }; });

  useIsoLayoutEffect(() => {
    // the trigger renders right before the backdrop
    const triggerEl = backdrop.current!.previousElementSibling as HTMLElement;
    const m = mount(() => new DialogEngine(root.current!, {
      trigger: triggerEl,
      backdrop: backdrop.current!,
      onClose: reason => { if (fromProp.current) return; cbs.current.onClose?.(reason); cbs.current.onOpenChange?.(false); },
    }));
    const d = m.instance;
    // tell onOpenChange when the trigger opens it
    const o = d.open.bind(d);
    d.open = () => { const was = d.isOpen; o(); if (!was && d.isOpen && !fromProp.current) cbs.current.onOpenChange?.(true); };
    engine.current = d;
    return () => { engine.current = null; m.dispose(); };
  }, []);

  // controlled
  React.useEffect(() => {
    const d = engine.current;
    if (!d || open === undefined || open === d.isOpen) return;
    fromProp.current = true;
    try { if (open) d.open(); else d.close("dismiss"); } finally { fromProp.current = false; }
  }, [open]);

  return (
    <>
      {trigger}
      <div ref={backdrop} className="fui fui-dialog dlg-backdrop" data-state="closed" />
      <div ref={root} className={["fui fui-dialog dlg", className].filter(Boolean).join(" ")} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-desc` : undefined}>
        <div className="cloth dlg__cloth" aria-hidden="true"><canvas /></div>
        <div className="dlg__body">
          <div className="dlg__inner" inert>
            <h2 className="dlg__title" id={`${id}-title`}>{title}</h2>
            {description && <p className="dlg__desc" id={`${id}-desc`}>{description}</p>}
            <div className="dlg__actions">{children}</div>
          </div>
        </div>
      </div>
    </>
  );
}
