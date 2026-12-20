/*
 * avatar-engine.js — draws weave avatars and turns speakers to cloth (see avatar.css). From avatar.js.
 *
 * Weave: every [data-weave] avatar gets a 1-bit dither pattern made from its
 * data-name: a soft field (a few blobs placed by a hash of the name) run
 * through the same 4×4 Bayer dither the cloth uses. Same name, same weave.
 *
 * The weave is drawn once and kept as an image, so the cloth (which draws
 * the page's own markup) can carry it too.
 *
 * Speaker: speaker(wrapper) returns { speak(on) }. While someone
 * speaks, their avatar turns to cloth and soft ripples run out from its
 * middle with a voice-like rhythm (cloth-drop.js speak()); when they stop
 * it lies flat again.
 */
import { Dither } from "./dither";
import { ClothDrop } from "./cloth-drop";

const BAYER = Dither.T4;
const ink = el => getComputedStyle(el).getPropertyValue("--fabric-text").trim() || "#e0e0e0";

// a small, stable random generator seeded from a string
/** @param {string} str */
function rng(str) {
  let h = 2166136261;
  for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Draw the weave for one avatar (into its img.avatar__weave, made if missing).
 * @param {HTMLElement} el  the .avatar, with data-name
 */
export function weave(el) {
  const name = el.dataset.name || "?";
  const size = el.getBoundingClientRect().width || 40;
  const dpr = Math.max(1, devicePixelRatio || 1);
  const cv = document.createElement("canvas");
  cv.width = cv.height = Math.round(size * dpr);
  const g = /** @type {CanvasRenderingContext2D} */ (cv.getContext("2d"));
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = rng(name);
  const blobs = Array.from({ length: 3 }, () => ({ x: 0.2 + r() * 0.6, y: 0.2 + r() * 0.6, s: 0.22 + r() * 0.22, w: 0.55 + r() * 0.5 }));
  const tilt = r() * Math.PI, freq = 2 + r() * 3;
  const cell = size >= 48 ? 2.5 : 2;                         // dot pitch, css px
  const n = Math.ceil(size / cell);
  g.clearRect(0, 0, size, size);
  g.fillStyle = ink(el);
  // quiet, like the initials beside it: how strong is the theme's (--fabric-weave, 0–1)
  const a = parseFloat(getComputedStyle(el).getPropertyValue("--fabric-weave"));
  g.globalAlpha = Number.isFinite(a) ? a : 0.72;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x + 0.5) / n, v = (y + 0.5) / n;
    let f = 0;
    for (const b of blobs) f += b.w * Math.exp(-(((u - b.x) ** 2) + ((v - b.y) ** 2)) / (b.s * b.s));
    f = f * 0.7 + 0.12 * Math.sin((u * Math.cos(tilt) + v * Math.sin(tilt)) * freq * Math.PI);
    if (f * 0.85 > BAYER[(y % 4) * 4 + (x % 4)]) g.fillRect(x * cell + 0.35, y * cell + 0.35, cell - 0.7, cell - 0.7);
  }
  g.globalAlpha = 1;
  let img = /** @type {HTMLImageElement | null} */ (el.querySelector("img.avatar__weave"));
  if (!img) {
    img = document.createElement("img");
    img.className = "avatar__weave";
    img.alt = "";
    el.prepend(img);
  }
  img.src = cv.toDataURL("image/png");
}

/**
 * Turn a wrapped avatar into a speaker (its cloth stage is used if it's there).
 * @param {HTMLElement} wrap  the .avatar-speaker, holding one .avatar
 */
export function speaker(wrap) {
  const avatar = wrap.querySelector(".avatar");
  let stage = /** @type {HTMLElement | null} */ (wrap.querySelector(":scope > .avatar-speaker__cloth"));
  if (!stage) {
    stage = document.createElement("div");
    stage.className = "cloth avatar-speaker__cloth";
    stage.setAttribute("aria-hidden", "true");
    stage.innerHTML = "<canvas></canvas>";
    wrap.prepend(stage);
  }
  const veil = new ClothDrop({ root: wrap, body: avatar, inner: avatar, stage, canvas: stage.querySelector("canvas"), tuck: 0 });
  veil.prerender();
  return {
    veil,
    /** @param {boolean} on */
    speak(on) {
      wrap.toggleAttribute("data-speaking", on);
      veil.speak(on);
    },
  };
}
