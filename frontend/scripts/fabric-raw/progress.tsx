"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Progress as Engine } from "@/lib/fabricui/progress-engine";
import "./progress.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Drawn = { set: (v: number, o?: { instant?: boolean }) => unknown; indeterminate: (on: boolean) => unknown; destroy: () => void };

/** What a ref gives you: set the value from code (instant skips the glide), or switch to indeterminate. */
export type ProgressHandle = {
  set: (value: number, options?: { instant?: boolean }) => void;
  indeterminate: (on: boolean) => void;
};

type Shared = {
  /** 0–100 (steps: how many are done). It glides there and never past it. */
  value?: number;
  /** Not known yet: a dithered band sweeps along the track. */
  indeterminate?: boolean;
  /** "done" turns the fill green; "paused" greys it. The colour blends over. */
  state?: "done" | "paused";
};

/** Runs one engine for the element, follows the props, and hands out the handle. */
function useDrawn<T extends HTMLElement>(ref: React.ForwardedRef<ProgressHandle>, value: number | undefined, indeterminate: boolean | undefined) {
  const el = React.useRef<T>(null);
  const bar = React.useRef<Drawn | null>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => Engine.get(el.current!) as Drawn);
    bar.current = m.instance;
    return () => { bar.current = null; m.dispose(); };
  }, []);
  const first = React.useRef(true);
  useIsoLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    if (value !== undefined) bar.current?.set(value);
  }, [value]);
  const firstInd = React.useRef(true);
  useIsoLayoutEffect(() => {
    if (firstInd.current) { firstInd.current = false; return; }
    bar.current?.indeterminate(!!indeterminate);
  }, [indeterminate]);
  React.useImperativeHandle(ref, () => ({
    set: (v, o) => { bar.current?.set(v, o); },
    indeterminate: on => { bar.current?.indeterminate(on); },
  }), []);
  return el;
}

export type ProgressProps = Omit<React.HTMLAttributes<HTMLDivElement>, "children"> & Shared & {
  /** 4, 6 (default) or 8px tall */
  size?: "sm" | "md" | "lg";
};

/**
 * Progress. How far along something is, drawn with the library's dither: the
 * fill's leading edge dissolves into 2px dots instead of ending in a hard
 * line, and closes up solid as it completes. Give it an aria-label.
 */
export const Progress = React.forwardRef<ProgressHandle, ProgressProps>(function Progress(
  { value = 0, indeterminate = false, state, size = "md", className, ...props },
  ref,
) {
  const [start] = React.useState({ value, indeterminate });
  const el = useDrawn<HTMLDivElement>(ref, value, indeterminate);
  return (
    <div
      ref={el}
      role="progressbar"
      className={cx("fui fui-progress progress", size !== "md" && `progress--${size}`, className)}
      data-value={start.value}
      data-indeterminate={start.indeterminate ? "" : undefined}
      data-state={state}
      {...props}
    />
  );
});

export type ProgressRingProps = React.HTMLAttributes<HTMLDivElement> & Shared & {
  /** Its width and height, in px (72 by default). */
  size?: number;
  /** What sits in the middle: the percentage, say. */
  children?: React.ReactNode;
};

/** The same, round. */
export const ProgressRing = React.forwardRef<ProgressHandle, ProgressRingProps>(function ProgressRing(
  { value = 0, indeterminate = false, state, size, className, style, children, ...props },
  ref,
) {
  const [start] = React.useState({ value, indeterminate });
  const el = useDrawn<HTMLDivElement>(ref, value, indeterminate);
  return (
    <div
      ref={el}
      role="progressbar"
      className={cx("fui fui-progress progress-ring", className)}
      style={size ? ({ "--s": `${size}px`, ...style } as React.CSSProperties) : style}
      data-value={start.value}
      data-indeterminate={start.indeterminate ? "" : undefined}
      data-state={state}
      {...props}
    >
      {children}
    </div>
  );
});

export type ProgressStepsProps = Omit<React.HTMLAttributes<HTMLDivElement>, "children"> & Omit<Shared, "indeterminate"> & {
  /** How many steps there are. */
  steps: number;
};

/** Steps: one segment each. Done ones are filled; the one you're on is half-lit in dots, and that light moves with you. */
export const ProgressSteps = React.forwardRef<ProgressHandle, ProgressStepsProps>(function ProgressSteps(
  { value = 0, steps, state, className, ...props },
  ref,
) {
  const [start] = React.useState(value);
  const el = useDrawn<HTMLDivElement>(ref, value, undefined);
  return (
    <div
      ref={el}
      role="progressbar"
      className={cx("fui fui-progress progress-steps", className)}
      data-steps={steps}
      data-value={start}
      data-state={state}
      {...props}
    />
  );
});
