"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { ContextMenu as ContextMenuEngine } from "@/lib/fabricui/context-menu-engine";
import "./context-menu.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** An action. `icon` is the inner markup of a 24×24 stroke icon (Hugeicons' `<path d="…" />`s). */
export type ContextMenuAction = {
  id: string;
  text: string;
  icon?: string;
  /** A shortcut shown at the row's end, like "⌘ D". */
  kbd?: string;
  /** Red: a destructive action. */
  danger?: boolean;
  /** Greyed out; skipped by the arrow keys. */
  disabled?: boolean;
  /** Makes it a toggle (a tick when true). Choosing it flips it. */
  checked?: boolean;
  /** A submenu (one level). */
  items?: ContextMenuItem[];
};
/** A row of the menu: an action, a separator, or a small group heading. */
export type ContextMenuItem = ContextMenuAction | { sep: true } | { group: string };

/** The running menu, for changing items on the fly (`menu.set(id, { disabled: false })`) or reading them (`menu.items`). */
export type ContextMenuHandle = ContextMenuEngine;

export type ContextMenuProps = {
  /** The rows. */
  items: ContextMenuItem[];
  /** The menu's accessible name. */
  label?: string;
  /** Called with the chosen action (a toggle arrives already flipped) and the element it was opened on. */
  onSelect?: (item: ContextMenuAction, target: HTMLElement) => void;
  /** Called as it opens, before it's placed: the last chance to change items with `menu.set(id, {…})`. */
  onOpen?: (target: HTMLElement, menu: ContextMenuHandle) => void;
  /** Open on elements matching this inside the area (e.g. ".file", "tr"). Leave out to open on the area itself. */
  selector?: string;
  /** Never open on elements matching this (another menu's targets, say). */
  ignore?: string;
  /** The running menu, to call `set()` on or read `items` from. */
  menuRef?: React.Ref<ContextMenuHandle | null>;
  /** The area that right-clicks open it on: one element (it gets a ref; nothing is wrapped round it). */
  children: React.ReactElement<{ ref?: React.Ref<HTMLElement>; className?: string }>;
  /** Passed on to the area (so one ContextMenu can sit inside another, both on the same area). */
  ref?: React.Ref<HTMLElement>;
};

function setRef<T>(ref: React.Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) (ref as React.RefObject<T | null>).current = value;
}

/**
 * Context menu. Right-click (long-press, or Shift+F10 / the Menu key on
 * something focused) the area or one of its `selector` elements: the menu
 * drops from the pointer as cloth and fits itself on screen. Submenus open at
 * once, with a safe triangle on the way to them. Keys: arrows, Home/End,
 * Enter or Space, → / ← into and out of a submenu, Escape, a letter jumps.
 * What it was opened on is marked with `data-context` while it's open.
 */
export function ContextMenu({ items, label = "Actions", onSelect, onOpen, selector, ignore, menuRef, children, ref }: ContextMenuProps) {
  const area = React.useRef<HTMLElement | null>(null);
  const engine = React.useRef<ContextMenuEngine | null>(null);
  const handlers = React.useRef({ onSelect, onOpen });
  useIsoLayoutEffect(() => { handlers.current = { onSelect, onOpen }; });
  // the items as last given (the menu works on its own copy, which it changes as toggles flip)
  const json = JSON.stringify(items);
  const given = React.useRef(json);

  useIsoLayoutEffect(() => {
    const m = mount(() => {
      const e = new ContextMenuEngine({
        label,
        items: JSON.parse(given.current),
        onSelect: (it, target) => handlers.current.onSelect?.(it, target),
        onOpen: (target, menu) => handlers.current.onOpen?.(target, menu),
      });
      e.bind(area.current!, selector ?? null, ignore ?? null);
      return e;
    });
    engine.current = m.instance;
    setRef(menuRef, m.instance);
    return () => { m.dispose(); engine.current = null; setRef(menuRef, null); };
    // set up again only when what it's bound to changes (items are synced below)
  }, [label, selector, ignore]);

  // new items: the menu takes a fresh copy and redraws
  React.useEffect(() => {
    if (json === given.current) return;
    given.current = json;
    const e = engine.current;
    if (!e) return;
    e.items = JSON.parse(json);
    e.set(undefined, {});            // (matches nothing: just redraws)
  }, [json]);

  const child = React.Children.only(children);
  const childRef = child.props.ref;
  return React.cloneElement(child, {
    ref: (node: HTMLElement | null) => {
      area.current = node;
      setRef(childRef, node);
      setRef(ref, node);
    },
    // the [data-context] mark on what it was opened on is scoped to this
    className: child.props.className?.split(" ").includes("fui-context-menu") ? child.props.className
      : [child.props.className, "fui-context-menu"].filter(Boolean).join(" "),
  });
}
