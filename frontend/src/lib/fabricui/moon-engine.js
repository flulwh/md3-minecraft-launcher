/*
 * moon-engine.js — Moon (moon.css). An orb for showing what an assistant is
 * doing: a small moon in 1-bit dots, and a shadow that passes across it like
 * an eclipse. Every dot is the same small round dot, either on or off: the light
 * is only how many are on, so the shadow's edge and the rim fall into a dither
 * stipple (an 8×8 ordered pattern laid over the surface). The dots sit on
 * the sphere and turn with it (so it has depth); the far side is hidden, so
 * it reads as a solid ball. Drawn on a 2D canvas (no WebGL), so a page can
 * hold many.
 *
 *   const m = new Moon(rootEl, { state: "thinking", size: 64 });
 *   m.set({ state: "done" });
 *
 *   idle       mostly in shadow: a bright crescent, turning slowly
 *   listening  the lit dots breathe with the voice (`level`, 0–1; made up if not given)
 *   thinking   an eclipse: the shadow slides across the moon, clears, and comes round again
 *   searching  a bright band sweeps across its face, back and forth
 *   speaking   it swells a little with each phrase
 *   done       full, and nearly still
 *   error      the whole moon turns red
 * Moving between states is a blend, never a cut. With reduced motion it's
 * drawn still, in its state. Off screen (or in a hidden tab) it stops.
 */

// how many dots for a moon this size (dense enough for the dither to read), and its radius (share of the box)
// (a small moon gets proportionally more, so beside a line of text it's as fine-grained as the large one)
const dotsFor = size => Math.round(size <= 32 ? size * size * 1.05 : Math.min(3600, size * size * 0.24));
const RADIUS = 0.43;

// what each state asks of the moon (blended toward, never jumped to)
//   move  the eclipse travelling (1) or the shadow held still (0); cover  how far the held
//   shadow sits over the face (0 clear … 1 nearly covering); scan  searching's band;
//   breathe  voice; swell  phrase pulse; red  error; spin  turning
const MODES = {
  idle:      { move: 0, cover: 0.62, scan: 0, breathe: 0, swell: 0, red: 0, spin: 0.22 },
  listening: { move: 0, cover: 0.2,  scan: 0, breathe: 1, swell: 0, red: 0, spin: 0.12 },
  thinking:  { move: 1, cover: 0,    scan: 0, breathe: 0, swell: 0, red: 0, spin: 0.3 },
  searching: { move: 0, cover: 0.15, scan: 1, breathe: 0, swell: 0, red: 0, spin: 0.16 },
  speaking:  { move: 0, cover: 0.1,  scan: 0, breathe: 0, swell: 1, red: 0, spin: 0.16 },
  done:      { move: 0, cover: 0,    scan: 0, breathe: 0, swell: 0, red: 0, spin: 0.06 },
  error:     { move: 0, cover: 0,    scan: 0, breathe: 0, swell: 0, red: 1, spin: 0.04 },
};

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

/**
 * n points spread evenly over the unit sphere (a golden-angle spiral), each
 * with a dither threshold: the 8×8 ordered matrix laid over the surface by
 * longitude and latitude, so neighbouring dots differ and any patch holds the
 * full range, as a Bayer cell does on a screen.
 */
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

export class Moon {
  /**
   * @param {HTMLElement} root  the .moon element (it holds the canvas)
   * @param {{ state?: keyof typeof MODES, size?: number, speed?: number, paused?: boolean, level?: number }} [options]
   */
  constructor(root, { state = "thinking", size = 64, speed = 1, paused = false, level } = {}) {
    this.root = root;
    this.cv = root.querySelector("canvas") || root.appendChild(document.createElement("canvas"));
    this.g = /** @type {CanvasRenderingContext2D} */ (this.cv.getContext("2d"));
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.t = 0;
    this.sweep = -0.6;     // where the travelling shadow is (thinking)
    this.spin = 0.4;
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
    // a dot: one small round dot, the same everywhere (a bit under a third of the spacing across), never under half a device pixel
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
    const k = 1 - Math.exp(-dt * 4), goal = MODES[this.state];
    for (const key in goal) this.p[key] += (goal[key] - this.p[key]) * k;
    this.sweep += dt * this.p.move * 0.55;
    this.spin += dt * this.p.spin;
    this.#draw();
    this.raf = requestAnimationFrame(t => this.#frame(t));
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
    // the shadow: a disc a touch larger than the moon. Travelling, it crosses from left to right
    // and loops (off the face at both ends, so the loop never shows); held, it sits over the
    // left of the face by `cover`
    const travel = ((this.sweep % 4.6) + 4.6) % 4.6 - 2.3;
    const held = 2.3 - 2.3 * Math.min(1, p.cover) * 0.82;
    const sx = p.move * travel + (1 - p.move) * -held, sy = 0, sr = 1.12;   // (centred and a little larger than the moon: mid-pass it covers the whole face, rim included)
    // the moon turns about an axis tipped toward us
    const cs = Math.cos(this.spin), sn = Math.sin(this.spin), tc = Math.cos(0.4), ts = Math.sin(0.4);
    const band = Math.sin(t * 1.5) * 0.85;

    const on = new Path2D(), off = new Path2D(), r = this.dot;
    for (const d of this.dots) {
      const x1 = d.x * cs + d.z * sn, z1 = -d.x * sn + d.z * cs;
      const y2 = d.y * tc - z1 * ts, z2 = d.y * ts + z1 * tc;
      if (z2 < 0.02) continue;                                      // the far side is hidden: a solid moon
      // left unsnapped, so the dots glide as the moon turns
      const px = c + x1 * R, py = c + y2 * R;
      // how lit this spot is: clear of the shadow (its edge a soft band), thinning toward the rim (it's round)
      const dx = x1 - sx, dy = y2 - sy, out = Math.sqrt(dx * dx + dy * dy) - sr;
      let v = Math.min(1, Math.max(0, (out + 0.1) / 0.22));
      v *= 0.5 + 0.5 * Math.pow(z2, 0.8);
      v = Math.min(0.99, v * 1.25);
      if (p.scan > 0.01) v += p.scan * 0.6 * Math.exp(-((x1 - band) ** 2) * 26) * z2;
      // 1-bit: on or off against this dot's threshold (the voice makes the thresholds shimmer)
      const th = p.breathe > 0.01 ? d.th + p.breathe * level * 0.3 * Math.sin(t * 9 + d.ph) : d.th;
      const to = v > th ? on : off;
      to.moveTo(px + r, py); to.arc(px, py, r, 0, 6.2832);
    }
    // off dots: faint, so the whole moon still reads; on dots: solid
    g.fillStyle = `rgba(${col},${size <= 32 ? 0.08 : 0.13})`;   // fainter when small, so it doesn't read as a grey ball
    g.fill(off);
    g.fillStyle = `rgba(${col},0.82)`;   // a touch under full, so the lit dots sit softer on the dark
    g.fill(on);
    g.globalAlpha = 1;
  }
}
