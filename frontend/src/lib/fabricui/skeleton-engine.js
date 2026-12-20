/*
 * skeleton-engine.js — the dither glint over every .skeleton on the page. From skeleton.js.
 *
 * Each skeleton gets a canvas. A soft band moves diagonally across the page;
 * where it passes, 2px dots light up through a 4×4 Bayer dither (the same
 * ordered dither as the cloth), so the shimmer is made of the library's dots
 * rather than a smooth gradient. The band crosses the whole .loadable (or the
 * lone skeleton) in one continuous sweep over all its shapes, and its clock
 * starts when the skeleton appears, so the first pass comes right away.
 * Only skeletons that are showing are drawn, at ~30fps; with reduced motion
 * nothing moves. A .loadable[data-fabric] shimmers as cloth instead. Any
 * element with [data-skeleton-area] (a table, say) sweeps as one, too.
 *
 * Changes from skeleton.js, for React: the loop runs while at least one
 * skeleton is mounted (start() returns its stop), instead of from page load.
 */
import { Dither } from "./dither";

const BAYER = Dither.T4;
const CELL = 2;            // dot pitch, css px
const SPEED = 400;         // px per second along the sweep
const WIDTH = 60;          // the band's softness, px
const REST = 0.45;         // seconds of calm between sweeps
// (looked up on first use, so the module can be imported where there's no window, as in server rendering)
let mq = null;
const reduce = { get matches() { return (mq ??= matchMedia("(prefers-reduced-motion: reduce)")).matches; } };
const dpr = () => Math.max(1, devicePixelRatio || 1);
let last = 0;
const clocks = new Map();  // each area's start time, while it's showing

/** @param {HTMLElement} el */
function prepare(el) {
  let cv = /** @type {any} */ (el.querySelector(":scope > canvas"));
  const r = el.getBoundingClientRect();
  const w = Math.round(r.width), h = Math.round(r.height);
  if (!w || !h) return null;
  if (!cv) {
    cv = document.createElement("canvas");
    cv.setAttribute("aria-hidden", "true");
    el.append(cv);
  }
  const d = dpr();
  if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) {
    cv.width = Math.round(w * d);
    cv.height = Math.round(h * d);
    cv._g = cv.getContext("2d");
    cv._g.setTransform(d, 0, 0, d, 0, 0);
  }
  cv._w = w; cv._h = h;
  return cv;
}

/**
 * @param {HTMLElement} el
 * @param {Element} area
 * @param {number} t
 */
function draw(el, area, t) {
  const cv = prepare(el);
  if (!cv) return;
  const g = cv._g, r = el.getBoundingClientRect(), a = area.getBoundingClientRect();
  g.clearRect(0, 0, cv._w, cv._h);
  // where the band is now, along a shallow diagonal of the area
  const span = a.width + a.height * 0.4 + WIDTH * 6;         // one full sweep, edge to edge
  const centre = ((t * SPEED) % (span + REST * SPEED)) - WIDTH * 3 + a.left + a.top * 0.4;
  // the shimmer's dots: the theme's (--fabric-shimmer), light on dark, dark on light
  g.fillStyle = getComputedStyle(el).getPropertyValue("--fabric-shimmer").trim() || "rgb(255 255 255 / 0.14)";
  const n = Math.ceil(cv._w / CELL), m = Math.ceil(cv._h / CELL);
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < n; x++) {
      const px = r.left + x * CELL, py = r.top + y * CELL;
      const u = px + py * 0.4;                              // page-space diagonal
      const v = Math.exp(-(((u - centre) / WIDTH) ** 2)) * 0.95;
      if (v < 0.04) continue;
      // page-aligned threshold, so dots line up across shapes
      const bx = Math.floor(px / CELL) & 3, by = Math.floor(py / CELL) & 3;
      if (v > BAYER[by * 4 + bx]) g.fillRect(x * CELL + 0.3, y * CELL + 0.3, CELL - 0.6, CELL - 0.6);
    }
  }
}

let raf = 0, users = 0;
/** @param {number} now */
function frame(now) {
  raf = requestAnimationFrame(frame);
  if (now - last < 32) return;                              // ~30fps is plenty for a glint
  last = now;
  if (reduce.matches) return;
  const seen = new Set();
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(".skeleton"))) {
    // only what's showing: skip hidden screens, loaded content and cloth
    if (!el.offsetParent || el.closest("[inert]") || el.closest(".loadable:not([data-loading])") ||
      el.closest(".loadable[data-fabric]")) continue;
    const area = el.closest(".loadable, [data-skeleton-area]") || el;   // one sweep across the whole area
    if (!clocks.has(area)) clocks.set(area, now);
    seen.add(area);
    draw(el, area, (now - clocks.get(area)) / 1000);
  }
  // anything that stopped showing starts its sweep afresh next time
  for (const area of clocks.keys()) if (!seen.has(area)) clocks.delete(area);
}

/** Run the glint (one loop for the whole page, however many skeletons there are). Returns its stop. */
export function start() {
  if (users++ === 0) raf = requestAnimationFrame(frame);
  let on = true;
  return () => {
    if (!on) return;
    on = false;
    if (--users === 0) { cancelAnimationFrame(raf); raf = 0; clocks.clear(); }
  };
}

export const Skeleton = {
  /**
   * How long n full passes of the glint take over an area (ms), so a loading
   * state can last exactly long enough to be seen: the nth band has just
   * left the far edge when this time is up.
   * @param {Element} area
   * @param {number} [n]
   */
  passes(area, n = 1) {
    const a = area.getBoundingClientRect();
    const span = a.width + a.height * 0.4 + WIDTH * 6;
    return Math.round((((n - 1) * (span + REST * SPEED)) + span) / SPEED * 1000);
  },
};
