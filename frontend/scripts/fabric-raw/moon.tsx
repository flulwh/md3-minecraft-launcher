"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Moon as MoonEngine } from "@/lib/fabricui/moon-engine";
import "./moon.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type MoonState = "idle" | "listening" | "thinking" | "searching" | "speaking" | "done" | "error";

const SAYS: Record<MoonState, string> = {
  idle: "Ready", listening: "Listening", thinking: "Thinking", searching: "Searching",
  speaking: "Speaking", done: "Done", error: "Something went wrong",
};

export type MoonProps = Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> & {
  /** What the assistant is doing. Default thinking. */
  state?: MoonState;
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
 * Moon. An orb for an assistant's states: a small moon in 1-bit dots, with a
 * shadow that passes across it like an eclipse. Thinking, the eclipse slides
 * across and comes round again; searching, a bright band sweeps its face;
 * listening, the dots breathe with the voice; speaking, it swells with each
 * phrase; done, it's full; error, it turns red. It takes the text colour (red
 * is the danger colour).
 */
export function Moon({ state = "thinking", size = 64, speed = 1, paused = false, level, label, className, style, ...props }: MoonProps) {
  const root = React.useRef<HTMLSpanElement>(null);
  const engine = React.useRef<MoonEngine | null>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => new MoonEngine(root.current!, { state, size, speed, paused, level }));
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
      className={`fui fui-moon moon ${className ?? ""}`}
      style={{ width: size, height: size, ...style }}
      {...props}
    >
      <canvas aria-hidden="true" />
    </span>
  );
}
