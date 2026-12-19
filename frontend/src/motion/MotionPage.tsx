import { onMount, type JSX } from "solid-js";
import { motionTokens } from "./config";
import { useMotionPreferences } from "./useMotionPreferences";

/** Entry only: we don't retain the previous route or risk stale business effects. */
export function MotionPage(props: { children: JSX.Element }) {
  const prefs = useMotionPreferences();
  let el: HTMLDivElement | undefined;

  onMount(() => {
    if (!el || prefs.reduce) return;
    const offset = prefs.effective === "full" ? 8 : 0;
    el.animate(
      [
        { opacity: 0, transform: offset ? `translateY(${offset}px)` : "none" },
        { opacity: 1, transform: "none" },
      ],
      {
        duration: motionTokens.duration.normal * 1000,
        easing: `cubic-bezier(${motionTokens.easing.enter.join(", ")})`,
        fill: "both",
      },
    );
  });

  return (
    <div ref={el} data-motion-page="">
      {props.children}
    </div>
  );
}
