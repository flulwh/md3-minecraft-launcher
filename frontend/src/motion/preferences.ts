import type { MotionPreference } from "../stores/uiStore";

/** OS reduced motion is a ceiling: an app setting cannot override it. */
export function effectiveMotion(preference: MotionPreference, systemReduced: boolean): MotionPreference {
  if (preference === "off") return "off";
  return systemReduced ? "reduced" : preference;
}
