import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";

/** Motion respects the OS preference globally; components should also omit opacity animation when reduced. */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
