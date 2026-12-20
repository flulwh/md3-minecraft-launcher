"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Select as SelectEngine } from "@/lib/fabricui/select-engine";
import "./select.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** One choice: its value, what it says, and a dim note on the right (a price, a count). */
export type SelectOption = { value: string; label: string; meta?: string; sep?: false };
/** A thin line between groups of options. */
export type SelectSeparator = { sep: true };

export type SelectProps = {
  /** The choices, in order; `{ sep: true }` draws a line between groups. */
  options: (SelectOption | SelectSeparator)[];
  /** The chosen value (controlled). */
  value?: string;
  /** The starting value when uncontrolled (the first option, if left out). */
  defaultValue?: string;
  /** Called with the new value when another option is picked. */
  onValueChange?: (value: string) => void;
  /** The field's name (the list's, and the trigger reads as it followed by the choice). */
  label?: string;
  /** Ids of what names the field, instead of label: the trigger reads as them followed by the choice. */
  "aria-labelledby"?: string;
  className?: string;
};

/**
 * Select. A single choice from a list that hangs from its field: the list
 * drops open as cloth, collapses plainly. Opens on click, Enter, Space or
 * ↓; arrows, Home and End move, Enter or Space picks, Escape closes, and
 * typing a letter jumps to the next option starting with it.
 */
export function Select({ options, value, defaultValue, onValueChange, label, className, ...props }: SelectProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<SelectEngine | null>(null);
  const onChange = React.useRef(onValueChange);
  useIsoLayoutEffect(() => { onChange.current = onValueChange; });
  // the value the engine starts from (kept up to date, for a rebuild when the options change)
  const current = React.useRef(value ?? defaultValue);
  const first = (o: (SelectOption | SelectSeparator)[]) => (o.find(x => !x.sep) as SelectOption | undefined)?.value;
  const [initialLabel] = React.useState(() => {
    const v = value ?? defaultValue ?? first(options);
    return (options.find(o => !o.sep && o.value === v) as SelectOption | undefined)?.label ?? "";
  });
  // rebuilt only when the options themselves change, not when a new array of the same ones is passed
  const key = JSON.stringify(options);

  useIsoLayoutEffect(() => {
    const opts = JSON.parse(key) as (SelectOption | SelectSeparator)[];
    const v = current.current;
    const m = mount(() => new SelectEngine(root.current!, {
      options: opts,
      value: v !== undefined && opts.some(o => !o.sep && o.value === v) ? v : undefined,
      onChange: (nv: string) => { current.current = nv; onChange.current?.(nv); },
    }));
    engine.current = m.instance;
    current.current = m.instance.value;
    return () => { m.dispose(); engine.current = null; };
  }, [key]);

  // controlled: follow the prop
  React.useEffect(() => {
    if (value === undefined || !engine.current) return;
    current.current = value;
    engine.current.setValue(value);
  }, [value]);

  // the trigger's name: the field's name, then the choice ("Plan, Pro")
  const uid = React.useId();
  const named = props["aria-labelledby"] ?? (label ? `${uid}-label` : undefined);
  return (
    <div ref={root} className={["fui fui-select sel", className].filter(Boolean).join(" ")}>
      {label && !props["aria-labelledby"] && <span id={`${uid}-label`} hidden>{label}</span>}
      <div className="sel__panel">
        <button className="sel__trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby={named ? `${named} ${uid}-value` : undefined}>
          <span className="sel__value"><span id={`${uid}-value`} data-value="" suppressHydrationWarning>{initialLabel}</span></span>
          <svg className="icon sel__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" /></svg>
        </button>
        <div className="cloth sel__cloth" aria-hidden="true"><canvas /></div>
        <div className="sel__body">
          <div className="sel__inner" inert>
            <ul className="sel__list" role="listbox" tabIndex={-1} aria-label={label} />
          </div>
        </div>
      </div>
    </div>
  );
}
