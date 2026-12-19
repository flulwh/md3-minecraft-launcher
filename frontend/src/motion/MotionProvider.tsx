import { useEffect, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { useMotionPreferences } from "./useMotionPreferences";

/** Supplies Motion and CSS components with the same effective preference. */
export function MotionProvider({ children }: { children: ReactNode }) {
  const { effective, reduce } = useMotionPreferences();
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = effective;
    return () => { delete root.dataset.motion; };
  }, [effective]);
  return <MotionConfig reducedMotion={reduce ? "always" : "never"}>{children}</MotionConfig>;
}
