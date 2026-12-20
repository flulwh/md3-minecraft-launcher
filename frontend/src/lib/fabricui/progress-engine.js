/*
 * progress-engine.js — draws every .progress, .progress-ring and .progress-steps
 * (see progress.css). From progress.js.
 *
 * Each one is a canvas. The value moves on a critically damped spring (it
 * glides to where it's told and never past it), and the fill's leading edge
 * is a dithered fade: 2px dots through the same 4×4 Bayer matrix as the
 * cloth, thinning out toward the value, so the edge looks like it's still
 * being woven. Near 100% the fade closes up and the fill finishes solid.
 * Indeterminate: a dithered band sweeps along the track. Colour changes
 * (done, paused) blend over ~200ms. Only draws while something is moving.
 *
 *   const bar = Progress.get(el);   // made on first use
 *   bar.set(64);                    // 0–100 (steps: the number of steps done)
 *   bar.set(0, { instant: true });
 *   bar.indeterminate(true);
 */
import { Dither } from "./dither";

const BAYER = Dither.T4;
const CELL = 2;                      // dot pitch, css px
const SPRING = 11;                   // value spring (critically damped), rad/s
const SWEEP = 1.6;                   // indeterminate: seconds per pass
// (looked up on first use, so the module can be imported where there's no window, as in server rendering)
let mq = null;
const reduce = { get matches() { return (mq ??= matchMedia("(prefers-reduced-motion: reduce)")).matches; } };
const smooth01 = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// colours: any CSS colour → [r, g, b, a]
let probe = null;
function parse(c) {
  probe ??= document.createElement("canvas").getContext("2d");
  probe.fillStyle = "#000";
  probe.fillStyle = c || "#000";
  const s = probe.fillStyle;
  if (s[0] === "#") return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 1];
  const m = s.match(/[\d.]+/g).map(Number);
  return [m[0], m[1], m[2], m[3] ?? 1];
}
const css = c => `rgb(${c[0].toFixed(1)} ${c[1].toFixed(1)} ${c[2].toFixed(1)} / ${c[3].toFixed(3)})`;

// one loop for all of them, running only while one is moving
const all = new Set();
let raf = 0, last = 0;
const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };
function loop(now) {
  const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
  last = now;
  let busy = false;
  for (const p of all) {
    if (!p.el.isConnected) { all.delete(p); continue; }
    if (p.tick(dt, now)) busy = true;
  }
  raf = busy ? requestAnimationFrame(loop) : 0;
}

/** Dots across [x0, x1] × [y0, y1], lit where cover(x, y) beats the Bayer threshold. */
function dots(g, x0, x1, y0, y1, cover) {
  for (let cy = Math.floor(y0 / CELL); cy * CELL < y1; cy++)
    for (let cx = Math.floor(x0 / CELL); cx * CELL < x1; cx++) {
      const c = cover((cx + 0.5) * CELL, (cy + 0.5) * CELL);
      if (c > BAYER[(cy & 3) * 4 + (cx & 3)]) g.fillRect(cx * CELL + 0.3, cy * CELL + 0.3, CELL - 0.6, CELL - 0.6);
    }
}

class Base {
  constructor(el) {
    this.el = el;
    el._progress = this;
    this.cv = document.createElement("canvas");
    this.cv.setAttribute("aria-hidden", "true");
    el.prepend(this.cv);
    this.g = this.cv.getContext("2d");
    this.target = this.x = this.v0();
    this.vx = 0;
    this.fill = null;
    this.ind = el.hasAttribute("data-indeterminate");
    this.ia = this.ind ? 1 : 0;
    this.aria();
    this.ro = new ResizeObserver(() => { this.dirty = true; kick(); });
    this.ro.observe(el);
    // a new state, or a new number of steps (redrawn, and its aria brought up to date)
    this.mo = new MutationObserver(recs => {
      if (recs.some(r => r.attributeName === "data-steps")) { this.aria(); this.dirty = true; }
      kick();
    });
    this.mo.observe(el, { attributes: true, attributeFilter: ["data-state", "data-steps"] });
    // the theme switched (on the page, or a wrapper above this): its colours come from the CSS, so redraw
    this.themes = new MutationObserver(recs => { if (recs.some(r => r.target.contains(el))) { this.dirty = true; kick(); } });
    this.themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"], subtree: true });
    all.add(this);
    el.setAttribute("data-ready", "");
    this.dirty = true;
    kick();
  }
  v0() { return Math.min(100, Math.max(0, +this.el.dataset.value || 0)); }
  max() { return 100; }

  /** Stop drawing it and let it go (its canvas is the caller's to remove). */
  destroy() {
    all.delete(this);
    this.ro.disconnect();
    this.mo.disconnect();
    this.themes.disconnect();
    if (this.el._progress === this) delete this.el._progress;
  }

  set(v, { instant = false } = {}) {
    this.target = Math.min(this.max(), Math.max(0, +v || 0));
    this.el.dataset.value = this.target;
    if (instant || reduce.matches) { this.x = this.target; this.vx = 0; }
    this.aria();
    kick();
    return this;
  }
  indeterminate(on) {
    this.ind = !!on;
    this.el.toggleAttribute("data-indeterminate", this.ind);
    if (reduce.matches) this.ia = this.ind ? 1 : 0;
    this.aria();
    kick();
    return this;
  }
  aria() {
    const el = this.el;
    el.setAttribute("aria-valuemin", "0");
    el.setAttribute("aria-valuemax", String(this.max()));
    if (this.ind) el.removeAttribute("aria-valuenow");
    else el.setAttribute("aria-valuenow", String(Math.round(this.target)));
  }

  tick(dt, now) {
    // the value: critically damped, so it never runs past the truth
    let moving = false;
    if (this.x !== this.target || this.vx) {
      const sub = 4, h = dt / sub;
      for (let i = 0; i < sub; i++) {
        this.vx += (-(SPRING * SPRING) * (this.x - this.target) - 2 * SPRING * this.vx) * h;
        this.x += this.vx * h;
      }
      if (Math.abs(this.x - this.target) < 0.01 * this.max() / 100 && Math.abs(this.vx) < 0.05) { this.x = this.target; this.vx = 0; }
      else moving = true;
    }
    // indeterminate fades in and out
    const ia = this.ind ? 1 : 0;
    if (this.ia !== ia) {
      this.ia += (ia - this.ia) * (1 - Math.exp(-dt * 10));
      if (Math.abs(this.ia - ia) < 0.01) this.ia = ia; else moving = true;
    }
    // colours follow the CSS (data-state), blended
    const cs = getComputedStyle(this.el);
    const f = parse(cs.getPropertyValue("--fill").trim());
    this.track = parse(cs.getPropertyValue("--track").trim());
    if (!this.fill || reduce.matches) this.fill = f;
    else {
      const k = 1 - Math.exp(-dt * 14);
      this.fill = this.fill.map((v, i) => v + (f[i] - v) * k);
      if (this.fill.some((v, i) => Math.abs(v - f[i]) > (i === 3 ? 0.004 : 0.5))) moving = true;
      else this.fill = f;
    }
    const sweeping = this.ia > 0 && !reduce.matches;
    if (moving || sweeping || this.dirty) {
      this.dirty = false;
      if (this.size()) this.draw(now / 1000);
    }
    return moving || sweeping;
  }

  size() {
    const r = this.el.getBoundingClientRect(), d = Math.max(1, devicePixelRatio || 1);
    if (!r.width) return false;
    const W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    this.g.setTransform(d, 0, 0, d, 0, 0);
    this.w = r.width; this.h = r.height;
    return true;
  }

  /** Where the indeterminate band is: centre and half-width, in px along a track of length L. */
  band(L, t) {
    const half = Math.max(30, L * 0.16);
    if (reduce.matches) return { c: L / 2, half: L / 2 };
    const p = (t / SWEEP) % 1;
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;   // in and out, like a shuttle
    return { c: -half + e * (L + half * 2), half };
  }
}

// ---------------------------------------------------------------- bar
class Bar extends Base {
  draw(t) {
    const { g, w, h } = this;
    g.clearRect(0, 0, w, h);
    g.save();
    g.beginPath();
    g.roundRect(0, 0, w, h, h * 0.4);
    g.clip();
    g.fillStyle = css(this.track);
    g.fillRect(0, 0, w, h);
    g.fillStyle = css(this.fill);
    if (this.ia < 1) {
      g.globalAlpha = 1 - this.ia;
      const px = (this.x / 100) * w;
      // the woven edge: up to 36px, closing up as it nears 100%
      const head = Math.min(Math.min(36, w * 0.14) * smooth01((100 - this.x) / 7), px);
      const solid = px - head;
      if (solid > 0) g.fillRect(0, 0, solid, h);
      if (head > 0.5) dots(g, solid, px, 0, h, x => 1 - (x - solid) / head);
    }
    if (this.ia > 0) {
      g.globalAlpha = this.ia;
      const { c, half } = this.band(w, t);
      // a solid core, dissolving into dots at both ends
      const core = half * 0.35;
      dots(g, c - half, c + half, 0, h, x => 1 - (Math.abs(x - c) - core) / (half - core));
    }
    g.restore();
  }
}

// ---------------------------------------------------------------- ring
class Ring extends Base {
  draw(t) {
    const { g, w } = this;
    const s = w, T = Math.max(4, Math.round(s * 0.085)), R = s / 2 - T / 2, o = s / 2;
    const TAU = Math.PI * 2;
    g.clearRect(0, 0, s, s);
    g.lineWidth = T;
    g.strokeStyle = css(this.track);
    g.beginPath(); g.arc(o, o, R, 0, TAU); g.stroke();
    g.fillStyle = g.strokeStyle = css(this.fill);
    // angle (0 at the top, clockwise) as a fraction of the turn
    const at = (x, y) => { let a = Math.atan2(y - o, x - o) / TAU + 0.25; return a - Math.floor(a); };
    const inRing = (x, y) => Math.abs(Math.hypot(x - o, y - o) - R) <= T / 2;
    if (this.ia < 1) {
      g.globalAlpha = 1 - this.ia;
      const f = this.x / 100, C = TAU * R;
      const head = Math.min((Math.min(36, C * 0.14) / C) * smooth01((100 - this.x) / 7), f);
      const solid = f - head;
      if (solid > 0) { g.beginPath(); g.arc(o, o, R, -Math.PI / 2, -Math.PI / 2 + solid * TAU); g.stroke(); }
      if (head > 0.002) dots(g, 0, s, 0, s, (x, y) => {
        if (!inRing(x, y)) return 0;
        const a = at(x, y);
        return a < solid || a > f ? 0 : 1 - (a - solid) / head;
      });
    }
    if (this.ia > 0) {
      g.globalAlpha = this.ia;
      // the band runs round the ring
      const turn = reduce.matches ? 0 : (t / (SWEEP * 0.8)) % 1, half = 0.17, core = half * 0.35;
      dots(g, 0, s, 0, s, (x, y) => {
        if (!inRing(x, y)) return 0;
        let d = Math.abs(at(x, y) - turn); d = Math.min(d, 1 - d);
        return 1 - (d - core) / (half - core);
      });
    }
    g.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------- steps
class Steps extends Base {
  constructor(el) {
    super(el);
    this.cur = [];
  }
  max() { return Math.max(1, +this.el.dataset.steps || 4); }
  v0() { return Math.min(this.max(), Math.max(0, +this.el.dataset.value || 0)); }
  aria() {
    super.aria();
    const n = this.max(), k = Math.round(this.target);
    this.el.setAttribute("aria-valuetext", k >= n ? `All ${n} steps done` : `Step ${k + 1} of ${n}`);
  }
  tick(dt, now) {
    // the step you're on is half-lit in dots; that light moves with you
    const n = this.max(), here = Math.round(this.target);
    let busy = false;
    for (let i = 0; i < n; i++) {
      const goal = i === here ? 0.42 : 0, c = this.cur[i] ?? goal;
      const next = reduce.matches ? goal : c + (goal - c) * (1 - Math.exp(-dt * 9));
      this.cur[i] = Math.abs(next - goal) < 0.005 ? goal : next;
      if (this.cur[i] !== goal) busy = true;
    }
    if (busy) this.dirty = true;
    return super.tick(dt, now) || busy;
  }
  draw() {
    const { g, w, h } = this, n = this.max(), gap = 4, sw = (w - gap * (n - 1)) / n;
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      const x0 = i * (sw + gap);
      g.save();
      g.beginPath();
      g.roundRect(x0, 0, sw, h, h * 0.4);
      g.clip();
      g.fillStyle = css(this.track);
      g.fillRect(x0, 0, sw, h);
      g.fillStyle = css(this.fill);
      const done = Math.min(1, Math.max(0, this.x - i)) * sw;
      if (this.cur[i] > 0) dots(g, x0 + done, x0 + sw, 0, h, () => this.cur[i]);
      if (done > 0) g.fillRect(x0, 0, done, h);
      g.restore();
    }
  }
}

/** @param {HTMLElement} el */
const make = el =>
  el._progress || new (el.classList.contains("progress-ring") ? Ring : el.classList.contains("progress-steps") ? Steps : Bar)(el);
export const Progress = { get: make };
