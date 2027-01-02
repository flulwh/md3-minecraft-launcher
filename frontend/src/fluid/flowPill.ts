import { play } from "@usefluid/motion";
import { createFlowSpring, FLOW_LEAD, FLOW_TRAIL } from "./flowSpring";
import { motionAllows } from "./prefs";
import { observeFluidNodes } from "./observe";

type Read = () => (() => void) | undefined;
const pending = new Set<Read>();
let frame = 0;

/** Read every dirty track before writing any geometry. Fluid's ticker only paints transforms. */
function schedule(read: Read): void {
  pending.add(read);
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const writes = Array.from(pending, fn => fn());
    pending.clear();
    for (const write of writes) write?.();
  });
}

function ensurePill(host: HTMLElement): HTMLElement {
  let pill = host.querySelector<HTMLElement>(":scope > .fk-flow-pill");
  if (!pill) {
    pill = document.createElement("span");
    pill.className = "fk-flow-pill";
    pill.setAttribute("aria-hidden", "true");
    host.prepend(pill);
  }
  return pill;
}

function measure(host: HTMLElement, item: HTMLElement) {
  // Local layout coordinates ignore the transient press scale and page translation.
  let left = 0;
  let top = 0;
  for (let node: HTMLElement | null = item; node && node !== host; node = node.offsetParent as HTMLElement | null) {
    left += node.offsetLeft;
    top += node.offsetTop;
  }
  return { left, top, width: item.offsetWidth, height: item.offsetHeight };
}

function bindTrack(host: HTMLElement, itemSelector: string): () => void {
  const pill = ensurePill(host);
  host.style.isolation = "isolate";
  const x0 = createFlowSpring(0, FLOW_TRAIL);
  const x1 = createFlowSpring(0, FLOW_LEAD);
  const y0 = createFlowSpring(0, FLOW_TRAIL);
  const y1 = createFlowSpring(0, FLOW_LEAD);
  let stop: (() => void) | undefined;
  let last: ReturnType<typeof measure> | undefined;
  const page = host.closest(".keep-alive-page");

  const paint = (): void => {
    if (!last) return;
    const sx = Math.max(0.01, (x1.value - x0.value) / last.width);
    const sy = Math.max(0.01, (y1.value - y0.value) / last.height);
    pill.style.transform = `translate3d(${x0.value}px,${y0.value}px,0) scale(${sx},${sy})`;
  };

  const move = (box?: ReturnType<typeof measure>): void => {
    stop?.();
    if (!box || !box.width || !box.height) {
      pill.style.opacity = "0";
      last = undefined;
      return;
    }
    // Only rebase on an actual target size change; never resize during interpolation.
    if (last?.width !== box.width) pill.style.width = `${box.width}px`;
    if (last?.height !== box.height) pill.style.height = `${box.height}px`;
    pill.style.opacity = "1";
    const right = box.left + box.width;
    const bottom = box.top + box.height;
    const previous = last;
    last = box;
    if (!previous || !motionAllows()) {
      x0.jump(box.left);
      x1.jump(right);
      y0.jump(box.top);
      y1.jump(bottom);
      paint();
      return;
    }
    const goingRight = box.left >= previous.left;
    const goingDown = box.top >= previous.top;
    x0.config = goingRight ? FLOW_TRAIL : FLOW_LEAD;
    x1.config = goingRight ? FLOW_LEAD : FLOW_TRAIL;
    y0.config = goingDown ? FLOW_TRAIL : FLOW_LEAD;
    y1.config = goingDown ? FLOW_LEAD : FLOW_TRAIL;
    x0.target = box.left;
    x1.target = right;
    y0.target = box.top;
    y1.target = bottom;
    paint();
    stop = play((dt) => {
      const left = x0.step(dt), right = x1.step(dt), top = y0.step(dt), bottom = y1.step(dt);
      paint();
      return left || right || top || bottom;
    });
  };

  let observed: HTMLElement | null = null;
  const read: Read = () => {
    if (!host.isConnected || (page && !page.hasAttribute("data-page-active"))) return;
    const item = host.querySelector<HTMLElement>(itemSelector);
    if (item !== observed) {
      if (observed) ro.unobserve(observed);
      if (item) ro.observe(item);
      observed = item;
    }
    const box = item ? measure(host, item) : undefined;
    if (box && last && box.left === last.left && box.top === last.top &&
        box.width === last.width && box.height === last.height) return;
    return () => move(box);
  };
  const refresh = () => schedule(read);
  const observer = new MutationObserver(refresh);
  observer.observe(host, {
    attributes: true,
    subtree: true,
    childList: true,
    attributeFilter: ["aria-pressed", "aria-selected", "aria-current", "data-active", "data-expanded", "hidden"],
  });
  if (page) observer.observe(page, { attributeFilter: ["data-page-active"] });
  const ro = new ResizeObserver(refresh);
  ro.observe(host);
  refresh();

  return () => {
    pending.delete(read);
    stop?.();
    observer.disconnect();
    ro.disconnect();
    pill.remove();
    host.style.removeProperty("isolation");
  };
}

export const pillBindings = {
  ".fk-sidebar": (host: HTMLElement) => bindTrack(host, ".fk-nav-item[data-active], .fk-nav-item[aria-current='page']"),
  ".fk-topnav": (host: HTMLElement) => bindTrack(host, ".fk-topnav__item[data-active], .fk-topnav__item[aria-current='page']"),
  ".fk-segmented": (host: HTMLElement) => bindTrack(host, ".fk-segmented__option[aria-pressed='true']"),
  ".fk-tabs__list": (host: HTMLElement) => bindTrack(host, ".fk-tabs__tab[aria-selected='true']"),
  ".settings-nav nav": (host: HTMLElement) => bindTrack(host, ".settings-nav__item[aria-current='true']"),
  ".market-rail__nav": (host: HTMLElement) => bindTrack(host, ".market-rail__item[aria-current='true'], .market-rail__item[data-active]"),
};

export function bindFlowPills(): () => void {
  return observeFluidNodes(pillBindings);
}
