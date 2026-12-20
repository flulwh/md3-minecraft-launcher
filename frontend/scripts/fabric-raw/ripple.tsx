"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Ripple as RippleEngine } from "@/lib/fabricui/ripple-engine";
import "./ripple.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type RippleState = "idle" | "listening" | "thinking" | "searching" | "speaking" | "done" | "error";

const SAYS: Record<RippleState, string> = {
  idle: "Ready", listening: "Listening", thinking: "Thinking", searching: "Searching",
  speaking: "Speaking", done: "Done", error: "Something went wrong",
};

export type RippleProps = Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> & {
  /** What the assistant is doing. Default thinking. */
  state?: RippleState;
  /** px. Tuned for 20 (beside text) and 64 (an avatar); other sizes use the nearer tuning. Default 64. */
  size?: number;
  /** Animation speed, 1 is normal. */
  speed?: number;
  /** Hold it still. */
  paused?: boolean;
  /** Listening: the voice's level, 0–1, from your audio. Left out, it makes one up. */
  level?: number;
  /** What it's read as. Default: the state, in words. */
  label?: string;
};

/**
 * Ripple. An orb for an assistant's states: a ball of 1-bit dots whose
 * surface moves like cloth. Thinking, creases chase each other across it;
 * searching, one sharp crease sweeps back and forth; listening, fine ripples
 * run over it with the voice; speaking, it swells with each phrase; done,
 * it's smooth and still; error, it turns red. It takes the text colour (red
 * is the danger colour).
 */
export function Ripple({ state = "thinking", size = 64, speed = 1, paused = false, level, label, className, style, ...props }: RippleProps) {
  const root = React.useRef<HTMLSpanElement>(null);
  const engine = React.useRef<RippleEngine | null>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => new RippleEngine(root.current!, { state, size, speed, paused, level }));
    engine.current = m.instance;
    return () => { engine.current = null; m.dispose(); };
    // set once; changes are passed on below
  }, []);
  useIsoLayoutEffect(() => { engine.current?.set({ state, size, speed, paused }); }, [state, size, speed, paused]);
  useIsoLayoutEffect(() => { engine.current?.set({ level }); }, [level]);
  return (
    <span
      ref={root}
      role="img"
      aria-label={label ?? SAYS[state]}
      className={`fui fui-ripple ripple ${className ?? ""}`}
      style={{ width: size, height: size, ...style }}
      {...props}
    >
      <canvas aria-hidden="true" />
    </span>
  );
}
