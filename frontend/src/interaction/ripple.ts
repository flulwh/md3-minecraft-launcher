export const RIPPLE_HOST_SELECTOR = [
  "button:not(:disabled)",
  "a.fk-btn",
  "a.fk-nav-item",
  "a.fk-icon-btn",
  ".fk-icon-btn",
  ".instance-card",
  ".market-item-card",
  ".market-card",
  ".home-row",
  ".home-quick__item",
  ".account-card",
  ".settings-nav__item",
  ".market-rail__item",
  ".tb__command",
  ".tb__ghost",
  ".tb-window-btn",
  ".fk-sidebar__account",
  ".fk-sidebar__collapse",
  ".fk-statusbar__account",
  ".fk-segmented__option",
  ".fk-tabs__tab",
].join(",");

export interface RippleGeometry {
  x: number;
  y: number;
  size: number;
}

/** Circle that starts at the pointer and covers the farthest corner. */
export function rippleGeometry(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): RippleGeometry {
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const size = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)) * 2;
  return { x, y, size };
}

export function findRippleHost(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const host = target.closest(RIPPLE_HOST_SELECTOR);
  if (!(host instanceof HTMLElement)) return null;
  if (host.matches(":disabled, [aria-disabled='true']")) return null;
  if (host.closest("[data-no-ripple]")) return null;
  return host;
}

export function motionAllowsRipple(root: HTMLElement = document.documentElement): boolean {
  const motion = root.dataset.motion;
  if (motion === "reduced" || motion === "off") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function spawnRipple(host: HTMLElement, clientX: number, clientY: number): void {
  const rect = host.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const { x, y, size } = rippleGeometry(rect, clientX, clientY);
  host.classList.add("md-ripple-host");
  let layer = host.querySelector<HTMLElement>(":scope > .md-ripple-layer");
  if (!layer) {
    layer = document.createElement("span");
    layer.className = "md-ripple-layer";
    layer.setAttribute("aria-hidden", "true");
    host.append(layer);
  }
  const ripple = document.createElement("span");
  ripple.className = "md-ripple";
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${x - size / 2}px`;
  ripple.style.top = `${y - size / 2}px`;
  layer.append(ripple);
  const remove = (): void => { ripple.remove(); };
  ripple.addEventListener("animationend", remove, { once: true });
  window.setTimeout(remove, 800);
}
