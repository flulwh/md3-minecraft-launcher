"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { ensureGooFilters } from "@/lib/fabricui/goo";
import { GooSteps as GooStepsEngine } from "@/lib/fabricui/goo-steps-engine";
import "./goo-steps.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type GooStepsProps = {
  /** The steps' names, in order (shown under their dots). Read when it mounts. */
  steps: string[];
  /** The chosen step's index (controlled). Leave out to let the slider keep its own. */
  value?: number;
  /** The starting step when uncontrolled. */
  defaultValue?: number;
  /** Called with the new step's index and name. */
  onValueChange?: (index: number, step: string) => void;
  /** The accessible name. */
  label?: string;
  className?: string;
};

const INSET = 5;   // GooSteps.INSET: the end dots line up with the track's ends

/**
 * Goo Steps. A bead on a string of step dots: it slides freely while you
 * drag, swallowing each dot it passes, and drops into the nearest step with a
 * little wobble when you let go. Click a step's name to go there. Keyboard:
 * arrows, Page Up/Down, Home/End.
 */
export function GooSteps({ steps, value, defaultValue = 0, onValueChange, label = "Step", className }: GooStepsProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<GooStepsEngine | null>(null);
  const onChange = React.useRef(onValueChange);
  useIsoLayoutEffect(() => { onChange.current = onValueChange; });
  // the steps and where it starts (the engine moves things from there on)
  const [init] = React.useState(() => ({ steps: steps.slice(), value: value ?? defaultValue }));
  const n = init.steps.length;

  useIsoLayoutEffect(() => {
    ensureGooFilters();
    const m = mount(() => {
      const e = new GooStepsEngine(root.current!, {
        steps: init.steps,
        value: init.value,
        onChange: (i: number, s: string) => onChange.current?.(i, s),
      });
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

  const f = (i: number) => i / (n - 1);
  return (
    <div
      ref={root}
      className={["fui fui-goo-steps gst", className].filter(Boolean).join(" ")}
      data-no-swipe=""
      style={{ "--x": f(init.value) } as React.CSSProperties}
    >
      <div className="gst__track"></div>
      <div className="gst__fill"></div>
      <div className="gst__goo">
        {init.steps.map((_, i) => (
          <div key={i} className="gst__dot" data-on={i <= init.value ? "" : undefined} style={{ "--x": f(i) } as React.CSSProperties}></div>
        ))}
        <div className="gst__knob"></div>
      </div>
      <div
        className="gx-handle gst__handle"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={init.value}
        aria-valuetext={init.steps[init.value]}
      ></div>
      <div className="gst__labels">
        {init.steps.map((s, i) => (
          <button
            key={i}
            className="gst__label"
            type="button"
            tabIndex={-1}
            data-on={i === init.value ? "" : undefined}
            // where GooSteps places it: the end ones flush with the track's ends, the rest centred on their dot
            style={{
              left: `calc(${INSET}px + ${f(i)} * (100% - ${2 * INSET}px))`,
              translate: i === 0 ? `-${INSET}px 0` : i === n - 1 ? `calc(-100% + ${INSET}px) 0` : "-50% 0",
            }}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
