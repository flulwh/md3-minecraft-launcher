import { createSpring, play } from "@usefluid/motion";
import { motionAllows } from "./prefs";

/** Animate the fraction of CSS --travel, including when a switch is resized mid-flight. */
export function bindSpringSwitch(track: HTMLElement): (() => void) | undefined {
  const knob = track.querySelector<HTMLElement>(".switch__knob");
  if (!knob || !motionAllows()) return;
  const target = () => Number(track.getAttribute("aria-checked") === "true");
  const progress = createSpring(target(), { w: 30, z: 0.74 });
  let stop: (() => void) | undefined;
  const observer = new MutationObserver(() => {
    if (target() === progress.target) return;
    progress.target = target();
    if (stop) return;
    const paint = () => {
      const stretch = Math.min(0.23, Math.abs(progress.velocity) * 0.018);
      knob.style.transform = `translate3d(calc(var(--travel) * ${progress.value}),0,0) scale(${1 + stretch},${1 - stretch * 0.36})`;
    };
    paint();
    stop = play(dt => {
      if (progress.step(dt)) {
        paint();
        return true;
      }
      knob.style.removeProperty("transform");
      stop = undefined;
      return false;
    });
  });
  observer.observe(track, { attributeFilter: ["aria-checked"] });
  return () => {
    observer.disconnect();
    stop?.();
    knob.style.removeProperty("transform");
  };
}
