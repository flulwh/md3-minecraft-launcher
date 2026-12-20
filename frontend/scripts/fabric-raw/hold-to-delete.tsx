"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { HoldDelete } from "@/lib/fabricui/holddelete";
import { HoldButton as HoldButtonEngine } from "@/lib/fabricui/holdbutton";
import "./hold-to-delete.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type HoldToDeleteItem = {
  /** The row's name (also used in "Deleted …" and the button's label). */
  name: string;
  /** The dim line under the name. */
  meta?: React.ReactNode;
  /** An icon (an `<svg className="icon">`) for the row's tile. */
  icon?: React.ReactNode;
};

export type HoldToDeleteHandle = {
  /** Put every original row back, one after another (each opens up and fades in). */
  restore: () => void;
};

export type HoldToDeleteProps = {
  /** The rows. Read when the list mounts; give it a new `key` to start over with other rows. */
  items: HoldToDeleteItem[];
  /** Called when a row's hold completes (the row shows "Deleted … Undo" until it closes up). */
  onDelete?: (item: HoldToDeleteItem, index: number) => void;
  /** Called when a deleted row's Undo is pressed. */
  onUndo?: (item: HoldToDeleteItem, index: number) => void;
  /** Called once the last row has closed up. */
  onEmpty?: () => void;
  /** Shown when every row is gone. */
  emptyText?: React.ReactNode;
  className?: string;
  ref?: React.Ref<HoldToDeleteHandle>;
};

const TRASH = (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.8516 16.3743L19.5 6H4.5L5.14839 16.3743C5.315 19.0401 5.39831 20.373 6.26426 21.1865C7.13021 22 8.46571 22 11.1367 22H12.8633C15.5343 22 16.8698 22 17.7357 21.1865C18.6017 20.373 18.685 19.0401 18.8516 16.3743Z" /><path d="M16 6H21M16 6L15.3778 4.34082C15.0007 3.33524 14.8122 2.83245 14.4402 2.50292C14.3213 2.39765 14.1904 2.3069 14.0501 2.2326C13.6109 2 13.074 2 12 2C10.926 2 10.3891 2 9.9499 2.2326C9.8096 2.3069 9.67865 2.39765 9.55982 2.50292C9.18783 2.83245 8.99928 3.33524 8.62219 4.34082L8 6M16 6H8M3 6H8" /><path d="M9.5 11V17M14.5 11V17" /></svg>
);
const UNDO = (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C16.9706 21 21 16.9706 21 12C21 7.02944 16.9706 3 12 3C8.66873 3 5.76018 4.80989 4.20404 7.5" /><path d="M3 3V4.27816C3 6.47004 3 7.56599 3.70725 8.16512C4.4145 8.76425 5.49553 8.58408 7.6576 8.22373L9 8" /></svg>
);

/**
 * Hold to delete: a list whose rows are deleted by holding their trash
 * button. A sheer cloth is drawn across the row as you hold; let go early and
 * it's drawn back off. Hold to the end and the cloth gathers the row up and is
 * lifted away; an Undo stays in its place for a few seconds, then the list
 * closes up. Keyboard: hold Space or Enter on the button.
 */
export function HoldToDelete({ items, onDelete, onUndo, onEmpty, emptyText = "All files deleted", className, ref }: HoldToDeleteProps) {
  const card = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<HoldDelete | null>(null);
  // the rows as they were when the list mounted: from here on the engine owns them
  const [rows] = React.useState(items);
  // each row element → its item's index (restore() puts fresh copies back)
  const index = React.useRef(new Map<Element, number>());
  const cb = React.useRef({ onDelete, onUndo, onEmpty });
  useIsoLayoutEffect(() => { cb.current = { onDelete, onUndo, onEmpty }; });

  const indexRows = () => {
    index.current = new Map([...card.current!.querySelector(".hd-list")!.children].map((r, i) => [r, i]));
  };

  useIsoLayoutEffect(() => {
    indexRows();
    const at = (row: HTMLElement) => index.current.get(row) ?? -1;
    const m = mount(() => new HoldDelete(card.current!, {
      onDelete: row => { const i = at(row); cb.current.onDelete?.(rows[i], i); },
      onUndo: row => { const i = at(row); cb.current.onUndo?.(rows[i], i); },
      onEmpty: () => cb.current.onEmpty?.(),
    }));
    engine.current = m.instance;
    return () => { m.dispose(); engine.current = null; };
    // the engine is made once, for the rows it was given
  }, []);

  React.useImperativeHandle(ref, () => ({
    restore() {
      engine.current?.restore();
      if (card.current) indexRows();
    },
  }), []);

  return (
    <div ref={card} className={["fui fui-hold-to-delete hd-card", className].filter(Boolean).join(" ")}>
      <ul className="hd-list">
        {rows.map((r, i) => (
          <li key={i} className="hd-row">
            <div className="hd-item">
              <span className="hd-icon">{r.icon}</span>
              <span className="hd-text"><span className="hd-name">{r.name}</span><span className="hd-meta">{r.meta}</span></span>
              <button className="hd-hold" type="button" aria-label={`Delete ${r.name}: press and hold`}>{TRASH}</button>
            </div>
            <div className="hd-gone"><span>Deleted <b>{r.name}</b></span><button className="hd-undo" type="button">{UNDO}Undo</button></div>
          </li>
        ))}
      </ul>
      <p className="hd-empty">{emptyText}</p>
    </div>
  );
}

export type HoldButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  /** The label. */
  label?: string;
  /** What it says once the hold completes. */
  doneLabel?: string;
  /** Called when the hold completes. */
  onConfirm?: () => void;
};

/**
 * Hold button: "Hold to delete" that a red knit cloth is drawn across as you
 * hold it. Let go early and it's drawn back out; hold to the end and the label
 * turns to the done text, the button gives a little squash, and the cloth
 * slides on out. Keyboard: hold Space or Enter.
 */
export function HoldButton({ label = "Hold to delete", doneLabel = "Deleted", onConfirm, className, ...props }: HoldButtonProps) {
  const el = React.useRef<HTMLButtonElement>(null);
  const confirm = React.useRef(onConfirm);
  useIsoLayoutEffect(() => { confirm.current = onConfirm; });
  // the label for the first paint, before the engine draws its own
  const [standIn, setStandIn] = React.useState(true);

  useIsoLayoutEffect(() => {
    const m = mount(() => new HoldButtonEngine(el.current!, { onConfirm: () => confirm.current?.() }));
    setStandIn(false);
    return () => m.dispose();
    // the engine reads the labels once, when it's made
  }, []);

  return (
    <button
      ref={el}
      type="button"
      className={["fui fui-hold-to-delete hb", className].filter(Boolean).join(" ")}
      data-label={label}
      data-done={doneLabel}
      {...props}
    >
      {standIn && <span className="hb__text">{label}</span>}
    </button>
  );
}
