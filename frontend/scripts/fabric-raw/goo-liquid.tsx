"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { ensureGooFilters } from "@/lib/fabricui/goo";
import { GooLiquid as GooLiquidEngine } from "@/lib/fabricui/goo-liquid-engine";
import "./goo-liquid.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type GooLiquidProps = {
  /** The value, 0 – 100 (controlled). Leave out to let the slider keep its own. */
  value?: number;
  /** The starting value when uncontrolled. */
  defaultValue?: number;
  /** Called with each new whole-number value. */
  onValueChange?: (value: number) => void;
  /** The accessible name. */
  label?: string;
  className?: string;
};

/**
 * Goo Liquid. A thick bar filled with liquid (a volume control). The
 * liquid's front reaches for your finger ahead of the rest of it, stretching
 * on a neck, then the body catches up and the surface settles flat. The
 * speaker's waves go at 0. Keyboard: arrows (Shift ×10), Page Up/Down, Home/End.
 */
export function GooLiquid({ value, defaultValue = 50, onValueChange, label = "Volume", className }: GooLiquidProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<GooLiquidEngine | null>(null);
  const onChange = React.useRef(onValueChange);
  useIsoLayoutEffect(() => { onChange.current = onValueChange; });
  // where it starts (the engine moves things from there on)
  const [init] = React.useState(() => Math.round(Math.min(100, Math.max(0, value ?? defaultValue))));

  useIsoLayoutEffect(() => {
    ensureGooFilters();
    const m = mount(() => {
      const e = new GooLiquidEngine(root.current!, { value: init, onChange: (v: number) => onChange.current?.(v) });
      root.current!.setAttribute("data-ready", "");   // the engine draws from here on
      return e;
    });
    engine.current = m.instance;
    return () => { m.dispose(); engine.current = null; };
  }, []);

  // controlled: follow the prop
  React.useEffect(() => {
    const e = engine.current;
    if (e && value !== undefined && value !== e.value) e.set(value);
  }, [value]);

  return (
    <div
      ref={root}
      className={["fui fui-goo-liquid gl", className].filter(Boolean).join(" ")}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={init}
      data-muted={init === 0 ? "" : undefined}
      data-no-swipe=""
      style={{ "--p": init / 100 } as React.CSSProperties}
    >
      <div className="gl__goo"><div className="gl__body"></div><div className="gl__head"></div></div>
      <span className="gl__icon"><svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 14.8135V9.18646C14 6.04126 14 4.46866 13.0747 4.0773C12.1494 3.68593 11.0603 4.79793 8.88232 7.02192C7.75439 8.17365 7.11085 8.42869 5.50604 8.42869C4.10257 8.42869 3.40084 8.42869 2.89675 8.77262C1.85035 9.48655 2.00852 10.882 2.00852 12C2.00852 13.118 1.85035 14.5134 2.89675 15.2274C3.40084 15.5713 4.10257 15.5713 5.50604 15.5713C7.11085 15.5713 7.75439 15.8264 8.88232 16.9781C11.0603 19.2021 12.1494 20.3141 13.0747 19.9227C14 19.5313 14 17.9587 14 14.8135Z" /><path className="gl__wave" d="M17 9C17.6254 9.81968 18 10.8634 18 12C18 13.1366 17.6254 14.1803 17 15" /><path className="gl__wave" d="M20 7C21.2508 8.36613 22 10.1057 22 12C22 13.8943 21.2508 15.6339 20 17" /></svg></span>
      <span className="gl__num">{init}</span>
    </div>
  );
}
