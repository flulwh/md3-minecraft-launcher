/**
 * Adapted from Magic UI's AnimatedListItem:
 * https://github.com/magicuidesign/magicui/blob/1675105373fda92091ead415113de76af5482c91/apps/www/registry/magicui/animated-list.tsx
 * MIT license, Copyright (c) Magic UI. See frontend/MAGIC_UI_LICENSE.txt.
 * The Tailwind classes were removed and reduced-motion support was added.
 */
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { motionTokens } from "../../motion";

export function AnimatedListItem({ children }: { children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.div
      initial={reducedMotion ? false : { y: 4, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={reducedMotion ? undefined : { y: 4, opacity: 0 }}
      transition={motionTokens.spring.snappy}
      layout={!reducedMotion}
      style={{ width: "100%" }}
    >
      {children}
    </motion.div>
  );
}
