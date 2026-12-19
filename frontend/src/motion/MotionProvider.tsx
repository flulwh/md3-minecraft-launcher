import { createEffect, onCleanup, type JSX } from "solid-js";
import { useMotionPreferences } from "./useMotionPreferences";

/** Supplies CSS components with the same effective preference. */
export function MotionProvider(props: { children: JSX.Element }) {
  const prefs = useMotionPreferences();
  createEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = prefs.effective;
    onCleanup(() => { delete root.dataset.motion; });
  });
  return <>{props.children}</>;
}
