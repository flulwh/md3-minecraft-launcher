import { play } from "@usefluid/motion";
import { createFlowSpring } from "./flowSpring";
import { motionAllows } from "./prefs";

const follow = { w: 22, z: 0.86 };

/**
 * Pointer light: a single composited glow follows the cursor.
 * The page itself stays untransformed, so sticky layout and text stay still.
 */
export function bindSpaceStage(): () => void {
  const root = document.documentElement;
  const stage = document.querySelector<HTMLElement>(".fk-main");
  if (!motionAllows(root) || !stage) return () => undefined;

  const glow = document.createElement("div");
  glow.className = "space-glow";
  glow.setAttribute("aria-hidden", "true");
  stage.prepend(glow);

  const x = createFlowSpring(stage.clientWidth * 0.5, follow);
  const y = createFlowSpring(stage.clientHeight * 0.4, follow);
  let stop: (() => void) | undefined;
  let frame = 0;
  let nextX = x.value;
  let nextY = y.value;

  const paint = (): void => {
    glow.style.transform = `translate3d(${x.value.toFixed(1)}px, ${y.value.toFixed(1)}px, 0)`;
  };

  const tick = (): void => {
    if (stop) return;
    stop = play((dt) => {
      const movingX = x.step(dt);
      const movingY = y.step(dt);
      paint();
      if (!movingX && !movingY) {
        stop = undefined;
        return false;
      }
      return true;
    });
  };

  const aim = (clientX: number, clientY: number): void => {
    const box = stage.getBoundingClientRect();
    if (box.width < 1 || box.height < 1) return;
    nextX = clientX - box.left;
    nextY = clientY - box.top;
    x.target = nextX;
    y.target = nextY;
    tick();
  };

  const onMove = (event: PointerEvent): void => {
    if (frame) return;
    const clientX = event.clientX;
    const clientY = event.clientY;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      aim(clientX, clientY);
    });
  };

  window.addEventListener("pointermove", onMove, { passive: true });
  paint();

  return () => {
    window.removeEventListener("pointermove", onMove);
    if (frame) window.cancelAnimationFrame(frame);
    stop?.();
    glow.remove();
  };
}
