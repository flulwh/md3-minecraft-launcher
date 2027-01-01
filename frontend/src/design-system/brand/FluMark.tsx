import { onCleanup, onMount } from "solid-js";
import { createMorpher, play, shapes } from "@usefluid/motion";

const MARK = "M22.5 22.5H97.5A22.5 22.5 0 0 1 120 45V97.5A22.5 22.5 0 0 1 97.5 120H22.5A22.5 22.5 0 0 1 0 97.5V45A22.5 22.5 0 0 1 22.5 22.5Z";
const LETTER = "M33.75 90V43.125C33.75 35.876 39.626 30 46.875 30H86.25V45H52.5V56.25H78.75V71.25H52.5V90H33.75Z";
const DOT = "M86.25 75H71.25V90H86.25V75Z";

function motionOff(): boolean {
  const mode = document.documentElement.dataset.motion;
  if (mode === "reduced" || mode === "off") return true;
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** flu monogram that arrives as a Fluid contour morph. */
export function FluMark({ size = 32 }: { size?: number }) {
  let plate: SVGPathElement | undefined;

  onMount(() => {
    if (!plate) return;
    const morpher = createMorpher(shapes.circle, { w: 14, z: 0.78, spread: 0.16 });
    if (motionOff()) {
      morpher.jump(MARK);
      plate.setAttribute("d", morpher.path());
      return;
    }
    morpher.to(MARK);
    const stop = play((dt) => {
      const moving = morpher.step(dt);
      plate?.setAttribute("d", morpher.path());
      return moving;
    });
    onCleanup(stop);
  });

  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ display: "block", "flex-shrink": 0 }}>
      <path ref={plate} d={shapes.circle} fill="var(--fluid-accent, var(--md-primary-container, #C8E6C0))" />
      <path d={LETTER} fill="var(--fluid-on-accent, var(--md-on-primary-container, #0E2A12))" />
      <path d={DOT} fill="var(--fluid-on-accent, var(--md-on-primary-container, #0E2A12))" />
    </svg>
  );
}
