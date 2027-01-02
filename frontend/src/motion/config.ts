/** Durations are in seconds, as expected by Motion. */
export const motionTokens = {
  duration: { instant: 0.08, fast: 0.12, normal: 0.22, slow: 0.34, cinematic: 0.52 },
  easing: { standard: [0.4, 0, 0.2, 1] as const, enter: [0.32, 0.72, 0, 1] as const },
  spring: {
    snappy: { type: "spring" as const, stiffness: 480, damping: 38, mass: 0.72 },
    smooth: { type: "spring" as const, stiffness: 280, damping: 32, mass: 0.86 },
    gentle: { type: "spring" as const, stiffness: 180, damping: 27, mass: 1 },
    expressive: { type: "spring" as const, stiffness: 260, damping: 29, mass: 0.8 },
  },
} as const;
