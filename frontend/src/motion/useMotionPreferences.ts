import { createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { uiStore } from "../stores/uiStore";
import { effectiveMotion } from "./preferences";

const query = "(prefers-reduced-motion: reduce)";

export function useMotionPreferences() {
  const [systemReduced, setSystemReduced] = createSignal(
    typeof window !== "undefined" && !!window.matchMedia?.(query).matches,
  );
  onMount(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia(query);
    const onChange = () => setSystemReduced(media.matches);
    media.addEventListener("change", onChange);
    onCleanup(() => media.removeEventListener("change", onChange));
  });
  const preference = uiStore((state) => state.motionPreference);
  const effective = createMemo(() => effectiveMotion(preference(), systemReduced()));
  return {
    get preference() { return preference(); },
    get effective() { return effective(); },
    get reduce() { return effective() === "reduced" || effective() === "off"; },
  };
}
