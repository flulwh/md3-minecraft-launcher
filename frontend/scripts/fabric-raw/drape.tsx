"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Drape as DrapeEngine } from "@/lib/fabricui/drape-engine";
import "./drape.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type DrapeState = "idle" | "listening" | "thinking" | "searching" | "speaking" | "done" | "error";

const SAYS: Record<DrapeState, string> = {
  idle: "Ready", listening: "Listening", thinking: "Thinking", searching: "Searching",
  speaking: "Speaking", done: "Done", error: "Something went wrong",
};

export type DrapeProps = Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> & {
  /** What the assistant is doing. Default thinking. */
  state?: DrapeState;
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
 * Drape. An orb for an assistant's states: a round cloth of 1-bit dots wrapped
 * over an unseen ball, gathering into folds at its hem. Thinking, it lifts and settles
 * as it turns; searching, a wave runs through the cloth; listening, it
 * trembles with the voice; speaking, it swells with each phrase; done, it's
 * snug and still; error, it turns red. It takes the text colour (red is the
 * danger colour).
 */
export function Drape({ state = "thinking", size = 64, speed = 1, paused = false, level, label, className, style, ...props }: DrapeProps) {
  const root = React.useRef<HTMLSpanElement>(null);
  const engine = React.useRef<DrapeEngine | null>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => new DrapeEngine(root.current!, { state, size, speed, paused, level }));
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
      className={`fui fui-drape drape ${className ?? ""}`}
      style={{ width: size, height: size, ...style }}
      {...props}
    >
      <canvas aria-hidden="true" />
    </span>
  );
}
