/** Durations are in seconds, as expected by Motion. */
export const motionTokens = {
  duration: { instant: 0.1, fast: 0.16, normal: 0.24, slow: 0.36, cinematic: 0.65 },
  easing: { standard: [0.2, 0, 0, 1] as const, enter: [0.16, 1, 0.3, 1] as const },
  spring: {
    snappy: { type: "spring" as const, stiffness: 420, damping: 32 },
    smooth: { type: "spring" as const, stiffness: 260, damping: 28 },
    gentle: { type: "spring" as const, stiffness: 180, damping: 24 },
    expressive: { type: "spring" as const, stiffness: 240, damping: 22 },
  },
} as const;
