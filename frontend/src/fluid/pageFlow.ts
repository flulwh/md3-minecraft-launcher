import { animateSurface, rise } from "./compositor";
import { motionAllows } from "./prefs";

const detail = /^\/(?:instances\/[^/]+|marketplace\/item\/[^/]+)$/;
let origin: { x: number; y: number; at: number } | undefined;

/** Called by the active Solid route only. Never rerun all the cards on a cache hit. */
export function enterPage(node: HTMLElement, path: string, revisit: boolean): Animation | undefined {
  const source = origin;
  origin = undefined;
  if (!motionAllows()) return;
  if (detail.test(path)) {
    const anchor = source && performance.now() - source.at < 600 ? `${source.x}% ${source.y}%` : "50% 16%";
    return animateSurface(node,
      { opacity: 0.76, transformOrigin: anchor, transform: "translate3d(0,8px,0) scale(.962)" },
      { opacity: 1, transformOrigin: anchor, transform: "none" }, "lift", 420);
  }
  if (revisit) return animateSurface(node, { opacity: 0.9 }, { opacity: 1 }, "settle", 155);
  return rise(node, 18);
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
      if (order < 8 && !node.closest("[aria-busy=true]")) {
        if (node.matches(".create-advanced__body")) {
          animateSurface(node, { opacity: 0.6, transform: "translateY(-6px) scaleY(.96)", transformOrigin: "top" },
            { opacity: 1, transform: "none", transformOrigin: "top" }, "lift", 315);
        } else {
          rise(node, node.matches(".home-deck,.home-hero,.set-section,.studio-card,.instance-card,.market-card") ? 16 : 10, Math.min(order, 5) * 34);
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
      ".tb,.fk-sidebar,.fk-statusbar": (node: HTMLElement) => {
        if (appeared.has(node)) return;
        appeared.add(node);
        const anim = rise(node, node.matches(".tb") ? -6 : 6);
        return () => anim?.cancel();
      },
      ".studio-chart__bar:not([data-empty])": (node: HTMLElement) => {
        const anim = animateSurface(node,
          { transform: "scaleY(0)", opacity: 0.5 },
          { transform: "none", opacity: 1 }, "lift", 450);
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
