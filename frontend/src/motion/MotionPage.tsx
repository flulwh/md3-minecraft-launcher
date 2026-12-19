import { createSignal, onMount, type JSX } from "solid-js";
import { motionTokens } from "./config";
import { useMotionPreferences } from "./useMotionPreferences";

/** Entry only: we don't retain the previous route or risk stale business effects. */
export function MotionPage(props: { children: JSX.Element }) {
  const prefs = useMotionPreferences();
  const [entered, setEntered] = createSignal(false);
  onMount(() => setEntered(true));
  return (
    <div
      style={{
        opacity: prefs.reduce || entered() ? 1 : 0,
        transform: prefs.reduce || entered() ? "none" : prefs.effective === "full" ? "translateY(8px)" : "none",
        transition: prefs.reduce ? "none" : `opacity ${motionTokens.duration.normal}ms ${motionTokens.easing.enter}, transform ${motionTokens.duration.normal}ms ${motionTokens.easing.enter}`,
      }}
    >
      {props.children}
    </div>
  );
}