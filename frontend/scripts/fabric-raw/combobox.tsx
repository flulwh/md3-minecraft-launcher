"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Combobox as Engine } from "@/lib/fabricui/combobox-engine";
import { weave } from "@/lib/fabricui/avatar-engine";
import "./badge.css";
import "./checkbox.css";
import "./avatar.css";
import "./combobox.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type ComboboxOption = {
  value: string;
  label: string;
  /** dim text on the right (a team, say) */
  meta?: string;
  /** a heading the option sits under, while nothing's typed */
  group?: string;
  /** HTML before the label, like an avatar (see avatarLead) */
  lead?: string;
  /** multiple: a coloured dot before the label (any CSS colour) */
  dot?: string;
};

type Common = {
  options: ComboboxOption[];
  /** what screen readers hear for the field (read once; so are placeholder, create and empty) */
  label: string;
  placeholder?: string;
  /** Offer to make one from what was typed: label(q) is the row's text (q comes as HTML), make(q) returns the new option. */
  create?: { label: (q: string) => string; make: (q: string) => ComboboxOption };
  /** What the list says when nothing matches (q comes as HTML). */
  empty?: (q: string) => string;
  className?: string;
  style?: React.CSSProperties;
};

export type ComboboxProps =
  | (Common & { multiple?: false; value?: string | null; defaultValue?: string | null; onValueChange?: (value: string) => void })
  | (Common & { multiple: true; value?: string[]; defaultValue?: string[]; onValueChange?: (value: string[]) => void });

export type ComboboxHandle = { open: () => void; close: (o?: { restore?: boolean }) => void };

/** An avatar for an option's lead: initials, or a weave made from the name. */
export function avatarLead(name: string, { weave: w = true }: { weave?: boolean } = {}) {
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const initials = name.trim().split(/\s+/).map(x => x[0]).join("").slice(0, 2).toUpperCase();
  return `<span class="avatar avatar--xs" data-name="${esc(name)}"${w ? " data-weave" : ""}>${esc(initials)}</span>`;
}

// weaves for any avatar leads that don't have theirs yet
const paint = (el: Element) => el.querySelectorAll<HTMLElement>(".avatar[data-weave]:not(:has(.avatar__weave))").forEach(a => weave(a));

/**
 * Combobox. A field you type into to find an option, or several. The list
 * hangs from behind the field, dropping open as cloth and collapsing plainly;
 * while you type it filters in place and the matched letters are lit.
 * Multiple: picks become chips in the field; Backspace in an empty field takes
 * the last one off. ↑ ↓ move, Enter picks, Escape closes, Tab leaves.
 */
export const Combobox = React.forwardRef<ComboboxHandle, ComboboxProps>(function Combobox(props, ref) {
  const { options, label, placeholder, create, empty, multiple = false, className, style } = props;
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<Engine | null>(null);
  const onChange = React.useRef(props.onValueChange as ((v: unknown) => void) | undefined);
  useIsoLayoutEffect(() => { onChange.current = props.onValueChange as (v: unknown) => void; });

  useIsoLayoutEffect(() => {
    const m = mount(() => new Engine(root.current!, {
      options, label, placeholder, create, empty, multiple,
      value: props.value !== undefined ? props.value : props.defaultValue,
      onChange: (v: unknown) => onChange.current?.(v),
      onRender: paint,
    }));
    engine.current = m.instance;
    return () => { engine.current = null; m.dispose(); };
    // set up once: options and texts are read when it starts
  }, []);

  // new options (loaded later, say): the list follows
  const optionsKey = JSON.stringify(options);
  const firstOptions = React.useRef(true);
  React.useEffect(() => {
    if (firstOptions.current) { firstOptions.current = false; return; }
    engine.current?.setOptions(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey]);

  // controlled: follow the value
  const value = props.value;
  const key = Array.isArray(value) ? value.join("\u0000") : value;
  React.useEffect(() => {
    const e = engine.current;
    if (!e || value === undefined) return;
    const now = e.multi ? [...e.value].join("\u0000") : e.value;
    if (now !== key) e.setValue(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  React.useImperativeHandle(ref, () => ({ open: () => engine.current?.open(), close: o => engine.current?.close(o) }), []);

  return <div ref={root} className={["fui fui-combobox fui-badge fui-checkbox fui-avatar cb", className].filter(Boolean).join(" ")} style={style} />;
});
