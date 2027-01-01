import { createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { createMorpher, play, shapes } from "@usefluid/motion";
import { useMotionPreferences } from "../motion/useMotionPreferences";

const ROUTE = [shapes.circle, shapes.square, shapes.triangle, shapes.flower, shapes.capsule, shapes.drop];
const CHECK = "M18 62L32 48L50 66L88 28L102 42L50 94Z";

/** Contour that keeps changing shape while a page or job is loading. */
export function MorphLoader(props: { done?: boolean; label?: string }) {
  let path!: SVGPathElement;
  const prefs = useMotionPreferences();
  const [visible, setVisible] = createSignal(false);
  const morpher = createMorpher(shapes.circle, { w: 18, z: 0.78, points: 64 });

  onMount(() => {
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(Boolean(entry?.isIntersecting)));
    observer.observe(path.ownerSVGElement!);
    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    const done = props.done;
    if (prefs.reduce || !visible()) {
      morpher.jump(done ? CHECK : shapes.circle);
      path.setAttribute("d", morpher.path());
      return;
    }
    let index = 1;
    let elapsed = 0;
    morpher.to(done ? CHECK : ROUTE[index]!);
    const stop = play(dt => {
      elapsed += dt;
      if (!done && elapsed >= 0.56) {
        elapsed = 0;
        index = (index + 1) % ROUTE.length;
        morpher.to(ROUTE[index]!);
      }
      const moving = morpher.step(dt);
      path.setAttribute("d", morpher.path());
      return !done || moving;
    });
    onCleanup(stop);
  });

  return (
    <span class="morph-loader" role="status" aria-label={props.label ?? "正在载入"}>
      <span class="morph-loader__stage" aria-hidden="true">
        <svg viewBox="-6 -6 132 132">
          <path ref={path} d={shapes.circle} fill="currentColor" />
        </svg>
      </span>
      <span class="morph-loader__label">{props.label ?? "正在载入"}</span>
    </span>
  );
}
