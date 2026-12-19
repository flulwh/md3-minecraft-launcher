import { motion } from "motion/react";
import type { ReactNode } from "react";
import { motionTokens } from "./config";
import { useMotionPreferences } from "./useMotionPreferences";

/** Entry only: we don't retain the previous route or risk stale business effects. */
export function MotionPage({ children }: { children: ReactNode }) {
  const { effective, reduce } = useMotionPreferences();
  return <motion.div initial={reduce ? false : { opacity: 0, y: effective === "full" ? 8 : 0 }}
    animate={{ opacity: 1, y: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.enter }}>
    {children}
  </motion.div>;
}
