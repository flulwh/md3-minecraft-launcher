"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { ensureGooFilters } from "@/lib/fabricui/goo";
import { GooRange as GooRangeEngine } from "@/lib/fabricui/goo-range-engine";
import "./goo-range.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type GooRangeProps = {
  /** The two values, low and high (controlled). Leave out to let the slider keep its own. */
  value?: [number, number];
  /** The starting values when uncontrolled. */
  defaultValue?: [number, number];
  min?: number;
  max?: number;
  /** The values snap to multiples of this. */
  step?: number;
  /** Called with both values whenever one of them changes. */
  onValueChange?: (value: [number, number]) => void;
  /** How a value is read out to screen readers (e.g. as a price). */
  format?: (value: number) => string;
  /** The accessible names of the low and high knobs. */
  labels?: [string, string];
  className?: string;
};

const frac = (v: number, min: number, max: number) => (Math.min(max, Math.max(min, v)) - min) / (max - min || 1);

/**
 * Goo Range. Two knobs on one bar; each knob melts into the bar between them,
 * and when they meet they fuse into a single drop. Keyboard on each knob:
 * arrows (Shift ×10), Page Up/Down, Home/End.
 */
export function GooRange({
  value,
  defaultValue = [20, 80],
  min = 0,
  max = 100,
  step = 1,
  onValueChange,
  format = String,
  labels = ["Minimum", "Maximum"],
  className,
}: GooRangeProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<GooRangeEngine | null>(null);
  const cb = React.useRef({ onValueChange, format });
  useIsoLayoutEffect(() => { cb.current = { onValueChange, format }; });
  // where it starts (the engine moves things from there on)
  const [init] = React.useState<[number, number]>(() => [...(value ?? defaultValue)] as [number, number]);

  useIsoLayoutEffect(() => {
    ensureGooFilters();
    const m = mount(() => {
      const e = new GooRangeEngine(root.current!, {
        min, max, step, values: init,
        format: (v: number) => cb.current.format(v),
        onChange: (v: number[]) => cb.current.onValueChange?.([v[0], v[1]]),
      });
      root.current!.setAttribute("data-ready", "");   // the engine draws from here on
      return e;
    });
    engine.current = m.instance;
    return () => { m.dispose(); engine.current = null; };
    // the engine is made once, with the limits it was given
  }, []);

  // controlled: follow the prop
  const v0 = value?.[0], v1 = value?.[1];
  React.useEffect(() => {
    const e = engine.current;
    if (!e || v0 === undefined || v1 === undefined) return;
    if (v0 !== e.values[0] || v1 !== e.values[1]) e.set([v0, v1]);
  }, [v0, v1]);

  const at = (i: number) => frac(init[i], min, max);
  return (
    <div
      ref={root}
      className={["fui fui-goo-range gr", className].filter(Boolean).join(" ")}
      data-no-swipe=""
      style={{ "--a": at(0), "--b": at(1) } as React.CSSProperties}
    >
      <div className="gr__track"></div>
      <div className="gr__fill"></div>
      <div className="gr__goo">
        <div className="gr__knob" style={{ "--x": at(0) } as React.CSSProperties}></div>
        <div className="gr__knob" style={{ "--x": at(1) } as React.CSSProperties}></div>
      </div>
      {[0, 1].map(i => (
        <div
          key={i}
          className="gx-handle gr__handle"
          role="slider"
          tabIndex={0}
          aria-label={labels[i]}
          aria-valuenow={init[i]}
          aria-valuetext={format(init[i])}
          aria-valuemin={i === 0 ? min : init[0]}
          aria-valuemax={i === 0 ? init[1] : max}
          style={{ "--x": at(i) } as React.CSSProperties}
        ></div>
      ))}
    </div>
  );
}
