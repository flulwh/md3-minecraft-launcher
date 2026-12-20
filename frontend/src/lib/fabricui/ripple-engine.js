/*
 * ripple-engine.js — Ripple (ripple.css). An orb for showing what an assistant
 * is doing: a ball of 1-bit dots whose surface moves like cloth. A crease runs
 * across it: the dots bunch into the fold and spread out behind it, and the
 * fold catches the light on one side and falls into shadow on the other. Every
 * dot is the same small round dot, on or off; the light is how many are on,
 * through an 8×8 ordered pattern laid over the surface. Drawn on a 2D canvas
 * (no WebGL), so a page can hold many.
 *
 *   const r = new Ripple(rootEl, { state: "thinking", size: 64 });
 *   r.set({ state: "done" });
 *
 *   idle       one slow, soft crease drifting across
 *   listening  fine ripples run over it with the voice (`level`, 0–1; made up if not given)
 *   thinking   creases chase each other across the ball
 *   searching  one sharp crease sweeps back and forth
 *   speaking   it swells a little with each phrase, a soft crease rolling through
 *   done       smooth and still
 *   error      the whole ball turns red
 * Moving between states is a blend, never a cut. With reduced motion it's
 * drawn still, in its state. Off screen (or in a hidden tab) it stops.
 */

// how many dots for a ball this size (a small ball gets proportionally more), and its radius (share of the box)
const dotsFor = size => Math.round(size <= 32 ? size * size * 1.6 : Math.min(6400, size * size * (size <= 64 ? 0.6 : 0.42)));
const RADIUS = 0.43;
// the creases run across the face at this angle (radians from horizontal): a little diagonal, like cloth
const ANGLE = 0.55;

// what each state asks of the ball (blended toward, never jumped to)
//   fold  how deep the creases are; chase  thinking's second crease; sweep  searching's back-and-forth;
//   fine  voice ripples; swell  phrase pulse; red  error; spin  turning; pace  how fast creases travel
const MODES = {
  idle:      { fold: 0.55, chase: 0, sweep: 0, fine: 0, swell: 0, red: 0, spin: 0.16, pace: 0.35 },
  listening: { fold: 0.15, chase: 0, sweep: 0, fine: 1, swell: 0, red: 0, spin: 0.1,  pace: 0.3 },
  thinking:  { fold: 1,    chase: 1, sweep: 0, fine: 0, swell: 0, red: 0, spin: 0.26, pace: 0.85 },
  searching: { fold: 0.9,  chase: 0, sweep: 1, fine: 0, swell: 0, red: 0, spin: 0.14, pace: 0.6 },
  speaking:  { fold: 0.5,  chase: 0, sweep: 0, fine: 0, swell: 1, red: 0, spin: 0.14, pace: 0.6 },
  done:      { fold: 0,    chase: 0, sweep: 0, fine: 0, swell: 0, red: 0, spin: 0.05, pace: 0.3 },
  error:     { fold: 0,    chase: 0, sweep: 0, fine: 0, swell: 0, red: 1, spin: 0.03, pace: 0.3 },
};

// an 8×8 ordered-dither matrix (64 thresholds, finest pairs weighing most: an even spread)
const BAYER = (() => {
  const b = [0, 2, 3, 1], out = new Float32Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    let v = 0;
    for (let s = 1; s <= 4; s <<= 1) v = v * 4 + b[(((y / s) & 1) << 1) | ((x / s) & 1)];
    out[y * 8 + x] = (v + 0.5) / 64;
  }
  return out;
})();

/** a CSS colour (hex or rgb) as [r, g, b] */
const rgbOf = s => {
  s = (s || "").trim();
  if (s.startsWith("#")) {
    const h = s.length === 4 ? s.slice(1).split("").map(c => c + c).join("") : s.slice(1, 7);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  const m = s.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map(Number) : [224, 224, 224];
};

/** n points spread evenly over the unit sphere, each with a dither threshold (the 8×8 matrix laid on by longitude and latitude) */
const sphere = n => {
  const out = [], cols = Math.round(Math.sqrt(n) * 2), rows = Math.round(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    const x = r * Math.cos(a), z = r * Math.sin(a);
    const u = Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * cols), v = Math.floor((Math.asin(y) / Math.PI + 0.5) * rows);
    out.push({ x, y, z, th: 0.03 + 0.94 * BAYER[(v & 7) * 8 + (u & 7)], ph: (i * 1.7) % 6.283 });
  }
  return out;
};

// the light: up and to the left, mostly in front (the face is lit; the creases make the shade)
const L = (() => { const v = [-0.4, -0.45, 0.8], l = Math.hypot(...v); return v.map(x => x / l); })();

export class Ripple {
  /**
   * @param {HTMLElement} root  the .ripple element (it holds the canvas)
   * @param {{ state?: keyof typeof MODES, size?: number, speed?: number, paused?: boolean, level?: number }} [options]
   */
  constructor(root, { state = "thinking", size = 64, speed = 1, paused = false, level } = {}) {
    this.root = root;
    this.cv = root.querySelector("canvas") || root.appendChild(document.createElement("canvas"));
    this.g = /** @type {CanvasRenderingContext2D} */ (this.cv.getContext("2d"));
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.t = 0;
    this.spin = 0.4;
    this.run = 0.6;          // how far the creases have travelled
    this.p = { ...(MODES[state] ?? MODES.thinking) };
    this.raf = 0;
    this.visible = true;
    this.set({ state, size, speed, paused, level });
    this.io = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.#wake(); });
    // the theme switched (on the page, or a wrapper above this): draw it again in the new ink (even when it's still)
    this.themes = new MutationObserver(recs => { if (recs.some(r => r.target.contains(this.root))) this.#draw(); });
    this.themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"], subtree: true });
    this.io.observe(root);
    this.onVis = () => this.#wake();
    document.addEventListener("visibilitychange", this.onVis);
    this.reduce.addEventListener?.("change", this.onVis);
  }

  /** Change any of state, size, speed, paused, level. */
  set({ state, size, speed, paused, level } = {}) {
    if (state && MODES[state]) this.state = state;
    if (speed != null) this.speed = Math.max(0, speed);
    if (paused != null) this.paused = paused;
    if (level !== undefined) this.level = level;
    if (size != null && size !== this.size) this.#size(size);
    this.root.dataset.state = this.state;
    this.colours = null;
    this.#wake();
  }

  destroy() {
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.io.disconnect();
    this.themes.disconnect();
    document.removeEventListener("visibilitychange", this.onVis);
    this.reduce.removeEventListener?.("change", this.onVis);
  }

  #size(size) {
    this.size = size;
    this.dots = sphere(dotsFor(size));
    const dpr = Math.max(1, Math.min(3, devicePixelRatio || 1));
    this.dpr = dpr;
    this.cv.width = this.cv.height = Math.round(size * dpr);
    this.cv.style.width = this.cv.style.height = size + "px";
    const spacing = size * RADIUS * Math.sqrt((4 * Math.PI) / this.dots.length);
    this.dot = Math.max(0.45 / dpr, spacing * 0.27);
  }

  #wake() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(now => this.#frame(now));
  }

  get #running() { return !this.paused && this.visible && !document.hidden && !this.reduce.matches; }

  #frame(now) {
    this.raf = 0;
    const dt = Math.min(1 / 20, Math.max(0, (now - this.last) / 1000)) * this.speed;
    this.last = now;
    if (!this.#running) {
      Object.assign(this.p, MODES[this.state]);
      this.#draw();
      return;
    }
    this.t += dt;
    const k = 1 - Math.exp(-dt * 3), goal = MODES[this.state];
    for (const key in goal) this.p[key] += (goal[key] - this.p[key]) * k;
    this.spin += dt * this.p.spin;
    this.run += dt * this.p.pace;
    this.#draw();
    this.raf = requestAnimationFrame(t => this.#frame(t));
  }

  /** The creases this frame: [position across the face, depth, width]. Each runs off one side and comes back from the other. */
  #creases() {
    const { p, t, run } = this, out = [];
    const across = s => ((s % 3.2) + 3.2) % 3.2 - 1.6;                 // -1.6 … 1.6: off the face at both ends
    const travel = 1 - p.sweep;
    // the main crease: travelling, or (searching) sweeping back and forth across the middle
    out.push([across(run) * travel + Math.sin(t * 1.3) * 0.85 * p.sweep, p.fold, 0.2 - 0.06 * p.sweep]);
    // thinking: a second crease chasing the first, half a lap behind
    if (p.chase > 0.01) out.push([across(run + 1.6), p.fold * p.chase * 0.85, 0.17]);
    return out;
  }

  #draw() {
    const { g, size, dpr, p, t } = this;
    // the theme's ink, read again whenever the theme changes (light: dark dots on white)
    const th = this.root.closest("[data-theme]")?.getAttribute("data-theme") || "";
    if (!this.colours || this.colours.th !== th) {
      const cs = getComputedStyle(this.root);
      this.colours = { th, ink: rgbOf(cs.color), danger: rgbOf(cs.getPropertyValue("--fabric-danger") || "#ff7a7a") };
    }
    const { ink, danger } = this.colours, kr = Math.min(1, Math.max(0, p.red));
    const col = ink.map((v, i) => Math.round(v + (danger[i] - v) * kr)).join(",");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);

    const phrase = Math.max(0, Math.sin(t * 5.2) * 0.6 + Math.sin(t * 2.3 + 1) * 0.4);
    const level = this.level ?? (0.5 + 0.5 * Math.sin(t * 7.1) * Math.sin(t * 2.9 + 0.7));
    const c = size / 2, R = size * RADIUS * (1 + 0.05 * p.swell * phrase);
    const cs = Math.cos(this.spin), sn = Math.sin(this.spin), tc = Math.cos(0.4), ts = Math.sin(0.4);
    // the direction across the creases (on the face), and along them
    const ax = Math.cos(ANGLE), ay = Math.sin(ANGLE);
    const creases = this.#creases();
    const on = new Path2D(), off = new Path2D(), r = this.dot;

    for (const d of this.dots) {
      const x1 = d.x * cs + d.z * sn, z1 = -d.x * sn + d.z * cs;
      let y2 = d.y * tc - z1 * ts, x2 = x1;
      const z2 = d.y * ts + z1 * tc;
      if (z2 < 0.02) continue;                                      // the far side is hidden: a solid ball
      // ---- the cloth: each crease lifts a ridge, pulls nearby dots into it, and tilts the surface either side
      let lift = 0, slope = 0, pull = 0;
      const across = x2 * ax + y2 * ay;
      for (const [c0, depth, width] of creases) {
        if (depth < 0.01) continue;
        // a gentle wobble along the crease, so it isn't ruler-straight
        const along = -x2 * ay + y2 * ax;
        const dd = (across - c0 - 0.08 * Math.sin(along * 3.2 + t * 0.9)) / width;
        const bump = Math.exp(-dd * dd);
        lift += depth * 0.07 * bump;
        slope += depth * -2 * dd * bump * 0.9;                       // the ridge's sides: one faces the light, one turns away
        pull += depth * -dd * bump * width * 0.35;                   // dots drawn in toward the ridge (bunching)
      }
      // listening: fine ripples over the whole face
      if (p.fine > 0.01) {
        const w = Math.sin(across * 26 - t * 6 + Math.sin(t * 1.7) * 2) * p.fine * (0.3 + 0.7 * level);
        lift += 0.012 * w; slope += 0.55 * w * Math.cos(across * 26 - t * 6);
      }
      x2 += ax * pull; y2 += ay * pull;
      const k = 1 + lift;
      // ---- the light: the sphere's own shading, with the crease's slope tipping the surface toward or away from it
      let nx = x2 - ax * slope * 1.3, ny = y2 - ay * slope * 1.3, nz = z2;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      let lit = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      lit *= 0.45 + 0.55 * Math.pow(z2, 0.7);
      lit = Math.min(0.98, lit * 1.02 + lift * 1.2);
      const px = c + x2 * R * k, py = c + y2 * R * k;
      const th = p.fine > 0.01 ? d.th + p.fine * level * 0.12 * Math.sin(t * 9 + d.ph) : d.th;
      const to = lit > th ? on : off;
      to.moveTo(px + r, py); to.arc(px, py, r, 0, 6.2832);
    }
    g.fillStyle = `rgba(${col},${size <= 32 ? 0.08 : 0.13})`;
    g.fill(off);
    g.fillStyle = `rgba(${col},0.82)`;   // a touch under full, so the lit dots sit softer on the dark
    g.fill(on);
  }
}
