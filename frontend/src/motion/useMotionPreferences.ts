import { useSyncExternalStore } from "react";
import { uiStore } from "../stores/uiStore";
import { effectiveMotion } from "./preferences";

const query = "(prefers-reduced-motion: reduce)";
function subscribe(onChange: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const media = window.matchMedia(query);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function snapshot() {
  return typeof window !== "undefined" && !!window.matchMedia?.(query).matches;
}

export function useMotionPreferences() {
  const preference = uiStore((state) => state.motionPreference);
  const systemReduced = useSyncExternalStore(subscribe, snapshot, () => false);
  const effective = effectiveMotion(preference, systemReduced);
  return { preference, effective, reduce: effective === "reduced" || effective === "off" };
}
