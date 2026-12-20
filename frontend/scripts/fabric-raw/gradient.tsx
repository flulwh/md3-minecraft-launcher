"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { GradientEngine } from "@/lib/fabricui/gradient-engine";
import "./gradient.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type GradientVariant = "glass" | "silk" | "fluted" | "weave" | "beam" | "thermal" | "mesh";

/** Ready-made colours for `colors`, deep to light. Blue is the default. */
export const GRADIENT_COLORS = {
  blue: ["#0b2a5e", "#2f74d6", "#bfe0ff"],
  violet: ["#2a0b5e", "#7b45e6", "#e2ccff"],
  rose: ["#4a0626", "#e0457b", "#ffd0e2"],
  ember: ["#4a1205", "#e2581f", "#ffd6ad"],
  mint: ["#03302b", "#18b89f", "#c6fff1"],
  mono: ["#1c1c1c", "#8a8a8a", "#f4f4f4"],
} as const;
export type GradientColorName = keyof typeof GRADIENT_COLORS;

export type GradientProps = Omit<React.HTMLAttributes<HTMLDivElement>, "color"> & {
  /** glass: liquid-glass ribbons with bright, colour-split rims. silk: soft satin folds. fluted: a glow seen through reeded glass. weave: the gradient woven into twill cloth. beam: light pouring between two black curves to a point. thermal: heat filling the frame, cold to hot, plumes rising. mesh: pools of colour drifting and blending. Default glass. */
  variant?: GradientVariant;
  /** Beam only: white light pumps along the line and splits through the point, as through a prism, into sky blue, pink, orange and cream. Default false. */
  prism?: boolean;
  /** How fast it flows, 1 is normal. */
  speed?: number;
  /** The library's dither, 0 (smooth) to 1 (coarse dots). Default 0.3. */
  dither?: number;
  /** The pointer stirs it. Default true. */
  interactive?: boolean;
  /** Hold it still. */
  paused?: boolean;
  /** Your own colours, deep to light (one to three), or one of GRADIENT_COLORS. Mesh takes up to five, one for each pool. Default: the theme's blues. */
  colors?: readonly string[];
};

/**
 * Gradient. An animated gradient that flows like liquid: glass ribbons with
 * bright, colour-split edges, or soft folds of silk. The pointer stirs it, and
 * it's finished in the library's dither, smooth to coarse dots. Put content
 * inside it; the gradient sits behind. It pauses off-screen, and with reduced
 * motion it holds still.
 */
export function Gradient({ variant = "glass", prism = false, speed = 1, dither = 0.3, interactive = true, paused = false, colors, className, children, ...props }: GradientProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<GradientEngine | null>(null);
  const key = colors?.join(",");
  useIsoLayoutEffect(() => {
    const m = mount(() => new GradientEngine(root.current!, { variant, prism, speed, dither, interactive, paused, colors }));
    engine.current = m.instance;
    return () => { engine.current = null; m.dispose(); };
    // set once; changes are passed on below
  }, []);
  useIsoLayoutEffect(() => { engine.current?.set({ variant, prism, speed, dither, interactive, paused, colors }); }, [variant, prism, speed, dither, interactive, paused, key]);
  return (
    <div ref={root} className={["fui fui-gradient grad", className].filter(Boolean).join(" ")} data-variant={variant} {...props}>
      <canvas className="grad__canvas" aria-hidden="true" />
      {children}
    </div>
  );
}
