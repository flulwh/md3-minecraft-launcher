"use client";

import * as React from "react";
import { GooSlide } from "@/lib/fabricui/goo-slide";
import "./radio.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type RadioOption = {
  value: string;
  label: React.ReactNode;
  /** a dim line under the label (cards) */
  hint?: React.ReactNode;
  /** on the right: a price, say */
  meta?: React.ReactNode;
  disabled?: boolean;
};

export type RadioGroupProps = Omit<React.HTMLAttributes<HTMLDivElement>, "onChange" | "defaultValue"> & {
  options: RadioOption[];
  /** The chosen option's value (controlled). */
  value?: string;
  /** The starting choice when uncontrolled. */
  defaultValue?: string;
  /** Called with the new value when the choice changes. */
  onValueChange?: (value: string) => void;
  /** "list": rows with a line between them. "cards": a highlight slides to the chosen card. */
  variant?: "list" | "cards";
  /** The radios' form name (one is made up if you leave it out). */
  name?: string;
};

/**
 * The dot on its own, a native radio input: white spreads from the centre of
 * the circle, then a dark dot pops in the middle; the old choice draws back
 * to its centre. Takes every <input> prop.
 */
export function Radio({ className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <span className={["fui fui-radio radio", className].filter(Boolean).join(" ")}>
      <input className="radio__input" type="radio" {...props} />
      <span className="radio__ring"><span className="radio__ink" /></span>
      <span className="radio__dot" />
    </span>
  );
}

/**
 * Radio group. One choice from a few, on native radios (so arrow keys,
 * labels and forms just work): a list, or cards with one highlight that
 * slides to the chosen card like a drop of liquid.
 */
export function RadioGroup({ options, value, defaultValue, onValueChange, variant = "list", name, className, ...props }: RadioGroupProps) {
  const [own, setOwn] = React.useState(defaultValue);
  const current = value !== undefined ? value : own;
  const auto = React.useId();
  const group = React.useRef<HTMLDivElement>(null);
  const hl = React.useRef<HTMLSpanElement>(null);
  const slide = React.useRef<{ place: (instant: boolean) => void } | null>(null);
  const cards = variant === "cards";

  // Cards: the highlight slides to the chosen card (goo-slide.js). Instant on load and resize.
  useIsoLayoutEffect(() => {
    if (!cards) return;
    const g = group.current!, el = hl.current!;
    const s = new GooSlide(el, { axis: "y" });
    const place = (instant: boolean) => {
      const on = g.querySelector("input:checked")?.closest("label") as HTMLElement | null | undefined;
      el.style.opacity = on ? "1" : "0";
      if (on) s.to(on, instant);
    };
    place(true);
    let live = true;
    document.fonts.ready.then(() => { if (live) place(true); });
    const ro = new ResizeObserver(() => place(true));
    ro.observe(g);
    slide.current = { place };
    return () => { live = false; ro.disconnect(); cancelAnimationFrame(s.raf ?? 0); slide.current = null; };
  }, [cards]);

  // the choice changed (a click, or your value): slide to it
  const first = React.useRef(true);
  useIsoLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    slide.current?.place(false);
  }, [current]);

  return (
    <div ref={group} role="radiogroup" className={["fui fui-radio", cards ? "radio-cards" : "radio-list", className].filter(Boolean).join(" ")} {...props}>
      {cards && <span ref={hl} className="radio-slide" aria-hidden="true" />}
      {options.map(o => (
        <label key={o.value} className={cards ? "radio-card" : "radio-row"}>
          <Radio
            name={name ?? auto}
            value={o.value}
            disabled={o.disabled}
            checked={current === o.value}
            onChange={() => { if (value === undefined) setOwn(o.value); onValueChange?.(o.value); }}
          />
          <span className="radio-row__text">
            <span className="radio-row__name">{o.label}</span>
            {o.hint != null && <span className="radio-row__hint">{o.hint}</span>}
          </span>
          {o.meta != null && <span className="radio-row__meta">{o.meta}</span>}
        </label>
      ))}
    </div>
  );
}
