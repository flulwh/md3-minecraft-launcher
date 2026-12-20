"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Tabs as Engine } from "@/lib/fabricui/tabs-engine";
import { GooSlide } from "@/lib/fabricui/goo-slide";
import "./tabs.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export type TabItem = { value: string; label: React.ReactNode; content: React.ReactNode };

export type TabsProps = {
  items: TabItem[];
  /** The open tab (controlled). */
  value?: string;
  /** The tab open at first when uncontrolled (the first one if left out). */
  defaultValue?: string;
  /** Called when another tab is chosen. */
  onValueChange?: (value: string) => void;
  /** The tab list's name, for screen readers. */
  label: string;
  className?: string;
  style?: React.CSSProperties;
};

/**
 * Tabs. The highlight slides to the chosen tab like a drop of liquid; the
 * panel stays put and its new content ripples in from the side it came from.
 * Panels share one height, so nothing jumps. Arrow keys move and select
 * (wrapping), Home and End jump.
 */
export function Tabs({ items, value, defaultValue, onValueChange, label, className, style }: TabsProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<Engine | null>(null);
  const id = React.useId();
  const index = (v: string | undefined) => Math.max(0, items.findIndex(t => t.value === v));
  const [start] = React.useState(() => index(value ?? defaultValue));
  // the latest props, for the engine's callbacks (the tabs can change after it starts)
  const latest = React.useRef({ items, value, onValueChange });
  useIsoLayoutEffect(() => { latest.current = { items, value, onValueChange }; });
  // the open tab's value, kept when the engine is set up again
  const openValue = React.useRef(items[start]?.value);
  const values = items.map(t => t.value).join("\u0000");

  // controlled: show the prop's tab (select() from code doesn't call onValueChange)
  const sync = React.useCallback(() => {
    const e = engine.current, { items, value } = latest.current;
    if (!e || value === undefined) return;
    e.select(Math.max(0, items.findIndex(t => t.value === value)));
    openValue.current = items[e.i]?.value;
  }, []);

  // set up again when the tabs change, so new ones work and each reports its own value
  useIsoLayoutEffect(() => {
    const at = latest.current.items.findIndex(t => t.value === openValue.current);
    let back = 0;
    const m = mount(() => new Engine(root.current!, {
      start: Math.max(0, at),
      onChange: i => {
        const v = latest.current.items[i]?.value;
        openValue.current = v;
        if (v !== undefined) latest.current.onValueChange?.(v);
        // controlled, and the parent kept its value: back to it
        clearTimeout(back);
        back = window.setTimeout(sync, 0);
      },
    }));
    engine.current = m.instance;
    openValue.current = latest.current.items[m.instance.i]?.value;
    return () => { clearTimeout(back); engine.current = null; m.dispose(); };
  }, [values, sync]);

  // controlled: follow the value
  React.useEffect(() => { sync(); }, [value, sync]);

  return (
    <div ref={root} className={cx("fui fui-tabs tabs", className)} style={style}>
      <div className="tabs__list" role="tablist" aria-label={label}>
        <span className="tabs__indicator" aria-hidden="true" />
        {items.map((t, i) => (
          <button key={t.value} className="tab" type="button" role="tab" id={`${id}-tab-${i}`} aria-controls={`${id}-panel-${i}`} aria-selected={i === start} tabIndex={i === start ? 0 : -1}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="tabs__card">
        {items.map((t, i) => (
          <section key={t.value} className="tabpanel" id={`${id}-panel-${i}`} role="tabpanel" aria-labelledby={`${id}-tab-${i}`}>
            <div className="cloth tabpanel__cloth" aria-hidden="true"><canvas /></div>
            <div className="tabpanel__body"><div className="tabpanel__inner">{t.content}</div></div>
          </section>
        ))}
      </div>
    </div>
  );
}

export type SegmentedProps = Omit<React.HTMLAttributes<HTMLDivElement>, "onChange" | "defaultValue"> & {
  options: { value: string; label: React.ReactNode }[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** The radios' form name (one is made up if you leave it out). */
  name?: string;
};

/**
 * Segmented: the same idea as one compact control, for a value. Native radios
 * (arrow keys just work) under one white pill that moves the library's gooey way.
 */
export function Segmented({ options, value, defaultValue, onValueChange, name, className, ...props }: SegmentedProps) {
  const [own, setOwn] = React.useState(defaultValue ?? options[0]?.value);
  const current = value !== undefined ? value : own;
  const auto = React.useId();
  const el = React.useRef<HTMLDivElement>(null);
  const place = React.useRef<((instant: boolean) => void) | null>(null);

  useIsoLayoutEffect(() => {
    const seg = el.current!;
    const pill = new GooSlide(seg.querySelector(".segmented__pill")!, { axis: "x", keepCross: true });
    const to = (instant: boolean) => { const on = seg.querySelector("input:checked")?.closest("label"); if (on) pill.to(on as HTMLElement, instant); };
    to(true);
    let live = true;
    document.fonts.ready.then(() => { if (live) to(true); });
    place.current = to;
    return () => { live = false; cancelAnimationFrame(pill.raf ?? 0); place.current = null; };
  }, []);
  const first = React.useRef(true);
  useIsoLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    place.current?.(false);
  }, [current]);

  return (
    <div ref={el} role="radiogroup" className={cx("fui fui-tabs segmented", className)} {...props}>
      <span className="segmented__pill" aria-hidden="true" />
      {options.map(o => (
        <label key={o.value} className="segmented__option">
          <input type="radio" name={name ?? auto} value={o.value} checked={current === o.value} onChange={() => { if (value === undefined) setOwn(o.value); onValueChange?.(o.value); }} />
          {o.label}
        </label>
      ))}
    </div>
  );
}
