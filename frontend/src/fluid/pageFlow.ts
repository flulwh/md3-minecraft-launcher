import { animatePlay, animateSurface } from "./compositor";
import { motionAllows } from "./prefs";

const detail = /^\/(?:instances\/[^/]+|marketplace\/item\/[^/]+)$/;
let origin: { x: number; y: number; at: number } | undefined;

/** Short settle that marks a content swap. Keep-alive revisits stay even quieter. */
function enterQuiet(node: HTMLElement, distance: number, duration: number, delay = 0): Animation | undefined {
  return animateSurface(node,
    { opacity: 0, translate: `0 ${distance}px`, scale: "0.985" },
    { opacity: 1, translate: "0 0", scale: "1" }, "lift", duration, delay);
}

const routeOrder = ["/", "/instances", "/marketplace", "/multiplayer", "/studio", "/settings", "/downloads", "/accounts", "/help"];

export function routeRank(path: string): number {
  const exact = routeOrder.indexOf(path);
  if (exact >= 0) return exact;
  if (path.startsWith("/instances/")) return routeOrder.indexOf("/instances") + 0.5;
  if (path.startsWith("/marketplace/")) return routeOrder.indexOf("/marketplace") + 0.5;
  return routeOrder.length;
}

export function flipDirection(from: string, to: string): number {
  return routeRank(to) < routeRank(from) ? -1 : 1;
}

function pageHost(node: HTMLElement): HTMLElement {
  return node.closest<HTMLElement>(".keep-alive-page") ?? node;
}

const hop = "cubic-bezier(0.18, 0.9, 0.22, 1)";
const bounce = "cubic-bezier(0.34, 1.45, 0.48, 1)";
const snapBack = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** Each station gets its own hop, tilt, and overshoot. Only transform and opacity move. */
export function stationEntrance(path: string, revisit: boolean, direction: number): Keyframe[] {
  const side = direction >= 0 ? 1 : -1;
  const soft = revisit ? 0.62 : 1;
  const pose = (x: number, y: number, turn: number, scale: number, opacity: number, offset: number, easing: string): Keyframe => ({
    // Start partly visible so a delayed first frame never shows an empty page.
    opacity: Math.max(opacity, 0.35),
    transform: `translate3d(${(x * soft).toFixed(1)}px, ${(y * soft).toFixed(1)}px, 0) rotate(${(turn * soft).toFixed(2)}deg) scale(${scale})`,
    offset,
    easing,
  });
  if (path.startsWith("/instances")) {
    return [
      pose(42 * side, 10, -4 * side, 0.96, 0, 0, hop),
      pose(-8 * side, -6, 2.2 * side, 1.025, 1, 0.58, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/marketplace")) {
    return [
      pose(0, 36, 3 * side, 0.94, 0, 0, hop),
      pose(0, -12, -1.6 * side, 1.03, 1, 0.55, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/multiplayer")) {
    return [
      pose(-36 * side, 0, 5 * side, 0.97, 0, 0, hop),
      pose(10 * side, -4, -2.4 * side, 1.02, 1, 0.6, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/studio")) {
    return [
      pose(0, 8, 0, 0.9, 0, 0, hop),
      pose(0, -8, -2 * side, 1.045, 1, 0.52, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/settings")) {
    return [
      pose(18 * side, -22, 2.5 * side, 0.97, 0, 0, hop),
      pose(-6 * side, 8, -1.4 * side, 1.015, 1, 0.57, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/downloads")) {
    return [
      pose(0, -28, -3 * side, 0.96, 0, 0, hop),
      pose(0, 10, 1.5 * side, 1.02, 1, 0.56, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/accounts")) {
    return [
      pose(28 * side, 14, 4 * side, 0.95, 0, 0, hop),
      pose(-10 * side, -5, -2 * side, 1.03, 1, 0.6, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  if (path.startsWith("/help")) {
    return [
      pose(-16 * side, 24, -3.5 * side, 0.95, 0, 0, hop),
      pose(6 * side, -9, 1.8 * side, 1.028, 1, 0.54, bounce),
      pose(0, 0, 0, 1, 1, 1, snapBack),
    ];
  }
  return [
    pose(0, 30, -2.4 * side, 0.95, 0, 0, hop),
    pose(0, -11, 1.6 * side, 1.035, 1, 0.56, bounce),
    pose(0, 0, 0, 1, 1, 1, snapBack),
  ];
}

function revealPage(host: HTMLElement): void {
  host.style.willChange = "";
  host.style.removeProperty("opacity");
  host.style.removeProperty("transform");
}

/** Called by the active Solid route only. Never rerun all the cards on a cache hit. */
export function enterPage(node: HTMLElement, path: string, revisit: boolean, direction = 1): () => void {
  const source = origin;
  origin = undefined;
  const host = pageHost(node);
  const settle = () => revealPage(host);
  if (!motionAllows()) {
    settle();
    return settle;
  }
  for (const running of host.getAnimations?.() ?? []) running.cancel();
  if (detail.test(path)) {
    const anchor = source && performance.now() - source.at < 600 ? `${source.x}% ${source.y}%` : "50% 42%";
    host.style.transformOrigin = anchor;
  } else {
    host.style.transformOrigin = "50% 70%";
  }
  host.style.willChange = "transform, opacity";
  const animation = animatePlay(host, stationEntrance(path, revisit, direction), revisit ? 420 : 520);
  // If the animation clock stalls, settle the page anyway.
  const timer = window.setTimeout(() => {
    if (animation && animation.playState !== "finished") animation.cancel();
    settle();
  }, 900);
  const stop = () => {
    window.clearTimeout(timer);
    animation?.cancel();
    settle();
  };
  if (animation) {
    animation.addEventListener("finish", () => {
      window.clearTimeout(timer);
      settle();
    }, { once: true });
    animation.addEventListener("cancel", settle, { once: true });
  } else {
    window.clearTimeout(timer);
    settle();
  }
  return stop;
}

/** Outgoing keep-alive page fades away while the next page comes in. */
export function leavePage(node: HTMLElement, direction = 1): Animation | undefined {
  if (!motionAllows()) return;
  const host = pageHost(node);
  host.style.transformOrigin = "50% 46%";
  host.style.willChange = "transform, opacity";
  const animation = animateSurface(host,
    { opacity: 1, transform: "translate3d(0, 0, 0) scale(1)" },
    { opacity: 0, transform: `translate3d(${-18 * direction}px, -4px, 0) scale(0.99)` },
    "lift", 300, 0, "forwards");
  const clear = () => { host.style.willChange = ""; };
  if (animation) {
    animation.addEventListener("finish", clear, { once: true });
    animation.addEventListener("cancel", clear, { once: true });
  } else {
    clear();
  }
  return animation;
}

const rows = [
  ".instance-select-wrap", ".instance-row", ".market-card:not(.market-card--loading)",
  ".account-card", ".home-row:not([aria-hidden])", ".studio-card", ".help-card", ".dl-stat",
  ".set-section", ".home-servers", ".home-library", ".home-transfer", ".home-quick",
  ".home-deck", ".market-about", ".market-versions", ".market-filter-panel",
  ".detail-overview", ".content-panel", ".dl-list", ".fk-empty", ".instance-bulkbar",
  ".settings-savebar", ".create-advanced__body", ".fk-error", ".java-block",
  ".studio-collections", ".studio-presets", ".studio-insights", ".studio-tools",
  ".home-hero__title", ".home-hero__sub", ".home-hero__facts", ".home-hero__actions",
  ".install-progress", ".repair-progress", ".version-list:not(.version-list--virtual)",
  ".account-profile-panel__switch", ".tb-notify-list", ".instance-picker", ".fk-drop",
].join(",");

const appeared = new WeakSet<HTMLElement>();

export function createPageFlow() {
  const remember = (event: MouseEvent) => {
    if (!(event.target instanceof Element) || !event.detail ||
        !event.target.closest(".instance-card,.instance-row,.market-card,.home-row")) return;
    origin = { x: event.clientX / window.innerWidth * 100, y: event.clientY / window.innerHeight * 100, at: performance.now() };
  };
  document.addEventListener("click", remember, true);
  // Keep native wheel/touch inertia. Only animate newly visible, non-virtual rows.
  const observer: IntersectionObserver | undefined = !motionAllows() || typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(entries => {
    let order = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting || !(entry.target instanceof HTMLElement)) continue;
      const node = entry.target;
      if (!node.isConnected || node.closest("[inert]")) continue;
      observer?.unobserve(node);
      delete node.dataset.flowPending;
      appeared.add(node);
      if (order < 4 && !node.closest("[aria-busy=true]")) {
        if (node.matches(".create-advanced__body")) {
          animateSurface(node, { opacity: 0.72, transform: "translateY(-4px)", transformOrigin: "top" },
            { opacity: 1, transform: "none", transformOrigin: "top" }, "settle", 190);
        } else {
          enterQuiet(node, 8, 240, Math.min(order, 3) * 22);
        }
        order++;
      }
    }
  }, { rootMargin: "0px 0px 32px" });
  return {
    bindings: {
      [rows]: (node: HTMLElement) => {
        if (appeared.has(node)) return;
        if (!observer || node.closest("[aria-busy=true]")) {
          appeared.add(node);
          return;
        }
        node.dataset.flowPending = "";
        observer.observe(node);
        return () => {
          observer.unobserve(node);
          delete node.dataset.flowPending;
        };
      },
      ".tb,.fk-sidebar,.fk-statusbar,.fk-dock": (node: HTMLElement) => {
        if (appeared.has(node)) return;
        appeared.add(node);
        const anim = enterQuiet(node, node.matches(".tb") ? -3 : 3, 170);
        return () => anim?.cancel();
      },
      ".studio-chart__bar:not([data-empty])": (node: HTMLElement) => {
        const anim = animateSurface(node,
          { transform: "scaleY(0.86)", opacity: 0.7 },
          { transform: "none", opacity: 1 }, "settle", 200);
        return () => anim?.cancel();
      },
    },
    dispose() {
      document.removeEventListener("click", remember, true);
      observer?.disconnect();
      origin = undefined;
    },
  };
}
