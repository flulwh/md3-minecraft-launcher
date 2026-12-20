"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { CommandMenu as CommandEngine } from "@/lib/fabricui/command-engine";
import "./command.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** One command. */
export type CommandItem = {
  id: string;
  label: string;
  /** The name of one of `icons`. */
  icon?: string;
  /** Its shortcut, shown on the right, one key per entry (["⌘", "N"]). */
  keys?: string[];
  /** More words it's found by (space-separated). */
  words?: string;
  /** A link, for onRun to follow. */
  href?: string;
};

export type CommandGroup = { name: string; items: CommandItem[] };

export type CommandMenuProps = {
  /** The commands, in titled groups. */
  groups: CommandGroup[];
  /** Icons by name: each is an icon's inner SVG markup on a 24-unit grid (Hugeicons' paths). */
  icons?: Record<string, string>;
  /** Called with the command that was picked (Enter or a click), as the menu closes. */
  onRun?: (item: CommandItem) => void;
  /** Open (controlled). */
  open?: boolean;
  /** Called when it opens or closes (the trigger, ⌘K / Ctrl+K, Escape, the backdrop, a run). */
  onOpenChange?: (open: boolean) => void;
  /** The trigger's text. */
  triggerLabel?: string;
  /** The search field's placeholder. */
  placeholder?: string;
  className?: string;
};

const SEARCH = ["M17 17L21 21", "M19 11C19 6.58172 15.4183 3 11 3C6.58172 3 3 6.58172 3 11C3 15.4183 6.58172 19 11 19C15.4183 19 19 15.4183 19 11Z"];

/**
 * Command menu. Search everything: opens from its trigger or ⌘K / Ctrl+K
 * (which also closes it), popping in like cloth (a soft scale-up with one
 * wave rippling out) and fading out quietly. Focus sits in the search field;
 * ↑↓ move the highlight, Enter runs it, Escape or the backdrop close.
 * Its backdrop and menu cover the nearest positioned ancestor.
 */
export function CommandMenu({
  groups,
  icons,
  onRun,
  open,
  onOpenChange,
  triggerLabel = "Search…",
  placeholder = "Type a command or search…",
  className,
}: CommandMenuProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const backdrop = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<CommandEngine | null>(null);
  const cb = React.useRef({ onRun, onOpenChange, open });
  useIsoLayoutEffect(() => { cb.current = { onRun, onOpenChange, open }; });
  const syncing = React.useRef(false);

  // controlled: show the prop (no onOpenChange: it's the parent's own value)
  const sync = React.useCallback(() => {
    const e = engine.current, o = cb.current.open;
    if (!e || o === undefined || o === e.isOpen) return;
    syncing.current = true;
    if (o) e.open(); else e.close();
    syncing.current = false;
  }, []);
  const listId = `${React.useId()}-list`;
  // rebuilt only when the commands themselves change
  const key = JSON.stringify([groups, icons ?? {}]);

  useIsoLayoutEffect(() => {
    const [g, i] = JSON.parse(key) as [CommandGroup[], Record<string, string>];
    let back = 0;
    const m = mount(() => new CommandEngine(root.current!, {
      trigger: trigger.current!,
      backdrop: backdrop.current!,
      groups: g,
      icons: i,
      onRun: (it: CommandItem) => cb.current.onRun?.(it),
      onOpenChange: (o: boolean) => {
        if (syncing.current) return;
        cb.current.onOpenChange?.(o);
        // controlled, and the parent kept its value: back to it
        clearTimeout(back);
        back = window.setTimeout(sync, 0);
      },
    }));
    engine.current = m.instance;
    return () => { clearTimeout(back); m.dispose(); engine.current = null; };
  }, [key, sync]);

  // controlled: follow the prop
  React.useEffect(() => { sync(); }, [open, sync]);

  const cls = (c: string) => ["fui fui-command", c, className].filter(Boolean).join(" ");
  return (
    <>
      <button ref={trigger} className={cls("cmd-trigger")} type="button" aria-haspopup="dialog">
        <svg className="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">{SEARCH.map(d => <path key={d} d={d} />)}</svg>
        <span className="cmd-trigger__label">{triggerLabel}</span>
        <span className="keys" aria-hidden="true"><kbd>⌘</kbd><kbd>K</kbd></span>
      </button>
      <div ref={backdrop} className={cls("cmd-backdrop")} data-state="closed" />
      <div ref={root} className={cls("cmd")} aria-label="Command menu">
        <div className="cloth cmd__cloth" aria-hidden="true"><canvas /></div>
        <div className="cmd__body">
          <div className="cmd__inner" inert>
            <div className="cmd__search">
              <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{SEARCH.map(d => <path key={d} d={d} />)}</svg>
              <input className="cmd__input" type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
                placeholder={placeholder} autoComplete="off" spellCheck="false" />
              <kbd aria-hidden="true">esc</kbd>
            </div>
            <div className="cmd__list" id={listId} role="listbox" aria-label="Commands"><div className="cmd__content" /></div>
            <div className="cmd__foot" aria-hidden="true">
              <span><span className="keys"><kbd>↑</kbd><kbd>↓</kbd></span>Navigate</span>
              <span><kbd>↵</kbd>Open</span>
              <span><kbd>esc</kbd>Close</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
