/** Durations are in seconds, as expected by Motion. */
export const motionTokens = {
  duration: { instant: 0.08, fast: 0.12, normal: 0.22, slow: 0.34, cinematic: 0.52 },
  easing: { standard: [0.4, 0, 0.2, 1] as const, enter: [0.16, 1, 0.3, 1] as const },
  spring: {
    snappy: { type: "spring" as const, stiffness: 420, damping: 32 },
    smooth: { type: "spring" as const, stiffness: 260, damping: 28 },
    gentle: { type: "spring" as const, stiffness: 180, damping: 24 },
    expressive: { type: "spring" as const, stiffness: 240, damping: 22 },
  },
} as const;
