"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { DropdownMenu as DropdownEngine } from "@/lib/fabricui/dropdown-engine";
import "./dropdown.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** An action. `icon` is the inner markup of a 24×24 stroke icon (Hugeicons' `<path d="…" />`s). */
export type DropdownMenuAction = {
  id: string;
  text: string;
  icon?: string;
  /** A shortcut shown at the row's end, like "⌘ ,". */
  kbd?: string;
  /** Red: a destructive action. */
  danger?: boolean;
  /** A submenu (one level), opened at once on hover. */
  items?: DropdownMenuAction[];
};
/** A row of the menu: an action or a separator. */
export type DropdownMenuItem = DropdownMenuAction | { sep: true };

export type DropdownMenuProps = Omit<React.HTMLAttributes<HTMLDivElement>, "onSelect" | "children"> & {
  /** The rows. */
  items: DropdownMenuItem[];
  /** Called with the chosen action. */
  onSelect?: (item: DropdownMenuAction) => void;
  /** What the trigger shows (before its chevron). */
  trigger: React.ReactNode;
  /** The menu's accessible name. */
  label?: string;
  /** The submenu's accessible name. */
  subLabel?: string;
};

/**
 * Dropdown menu. The trigger opens a menu of actions that drops open as
 * cloth and collapses plainly; a submenu opens the instant its row is
 * hovered, and a safe triangle keeps it open on the way over. Keys: arrows,
 * Home/End, Enter or Space, → / ← into and out of the submenu, Escape, a
 * letter jumps.
 */
export function DropdownMenu({ items, onSelect, trigger, label, subLabel, className, ...props }: DropdownMenuProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const handler = React.useRef(onSelect);
  useIsoLayoutEffect(() => { handler.current = onSelect; });
  const json = JSON.stringify(items);

  useIsoLayoutEffect(() => {
    const m = mount(() => new DropdownEngine(root.current!, { items: JSON.parse(json), onSelect: it => handler.current?.(it) }));
    return () => m.dispose();
  }, [json]);

  return (
    <div ref={root} className={["fui fui-dropdown dd", className].filter(Boolean).join(" ")} {...props}>
      <div className="dd__panel">
        <button className="dd__trigger" type="button" aria-haspopup="menu" aria-expanded="false">
          <span className="dd__who">{trigger}</span>
          <svg className="icon dd__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" /></svg>
        </button>
        <div className="cloth dd__cloth" aria-hidden="true"><canvas></canvas></div>
        <div className="dd__body">
          <div className="dd__inner" inert><div className="dd__menu" role="menu" tabIndex={-1} aria-label={label}></div></div>
        </div>
      </div>
      <div className="dd__sub" data-state="closed" inert>
        <div className="dd__menu" role="menu" tabIndex={-1} aria-label={subLabel}></div>
      </div>
    </div>
  );
}
