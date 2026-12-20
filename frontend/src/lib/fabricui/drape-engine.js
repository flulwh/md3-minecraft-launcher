/*
 * drape-engine.js — Drape (drape.css). An orb for showing what an assistant is
 * doing: a round cloth of 1-bit dots wrapped over an unseen ball. Over the top
 * it lies smooth; past the widest point there's more cloth than ball, so it
 * gathers into soft folds that deepen toward an uneven hem, tucked under. From
 * the front it reads as an orb in a cloth. Every dot is the same small round dot, on or off: the light is how
 * many are on, through an 8×8 ordered pattern laid on the sheet's own grid,
 * so it reads as dithered cloth. Drawn on a 2D canvas (no WebGL).
 *
 *   const d = new Drape(rootEl, { state: "thinking", size: 64 });
 *   d.set({ state: "done" });
 *
 *   idle       draped, a slow ripple through the cloth
 *   listening  the cloth trembles with the voice (`level`, 0–1; made up if not given)
 *   thinking   it lifts and settles, lifts and settles, turning as it goes
 *   searching  a wave runs round the hem and up through the sheet
 *   speaking   it swells a little with each phrase
 *   done       settled snug and still
 *   error      the whole sheet turns red
 * Moving between states is a blend, never a cut. With reduced motion it's
 * drawn still, in its state. Off screen (or in a hidden tab) it stops.
 */

// the sheet: dots along each side for a drape this size (finer as it grows), and the ball's radius (share of the box)
const gridFor = size => (size <= 32 ? 38 : Math.min(84, Math.round(size * 0.9)));
const BALL = 0.38;
// how far round the ball the cloth's edge reaches from the top (radians: past the widest point, tucking
// under), how many folds gather round the hem, and how deep they are
const REACH = 2.2, FOLDS = 9, PLEAT = 0.07;

// what each state asks of the sheet (blended toward, never jumped to)
//   wrap  how far it's settled (0 floating flat above the ball … 1 draped); lift  how far
//   thinking lifts it each breath; wave  a wave through the cloth; tremble  voice;
//   swell  phrase pulse; red  error; spin  turning
const MODES = {
  idle:      { wrap: 0.94, lift: 0,    wave: 0.18, tremble: 0, swell: 0, red: 0, spin: 0.14 },
  listening: { wrap: 0.96, lift: 0,    wave: 0,    tremble: 1, swell: 0, red: 0, spin: 0.1 },
  thinking:  { wrap: 0.97, lift: 0.36, wave: 0.25, tremble: 0, swell: 0, red: 0, spin: 0.34 },
  searching: { wrap: 0.97, lift: 0,    wave: 1,    tremble: 0, swell: 0, red: 0, spin: 0.18 },
  speaking:  { wrap: 0.97, lift: 0,    wave: 0.1,  tremble: 0, swell: 1, red: 0, spin: 0.14 },
  done:      { wrap: 1,    lift: 0,    wave: 0,    tremble: 0, swell: 0, red: 0, spin: 0.03 },
  error:     { wrap: 1,    lift: 0,    wave: 0,    tremble: 0, swell: 0, red: 1, spin: 0.02 },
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

// the light: up, to the left, a little in front
const L = (() => { const v = [-0.5, -0.75, 0.45], l = Math.hypot(...v); return v.map(x => x / l); })();

export class Drape {
  /**
   * @param {HTMLElement} root  the .drape element (it holds the canvas)
   * @param {{ state?: keyof typeof MODES, size?: number, speed?: number, paused?: boolean, level?: number }} [options]
   */
  constructor(root, { state = "thinking", size = 64, speed = 1, paused = false, level } = {}) {
    this.root = root;
    this.cv = root.querySelector("canvas") || root.appendChild(document.createElement("canvas"));
    this.g = /** @type {CanvasRenderingContext2D} */ (this.cv.getContext("2d"));
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.t = 0;
    this.spin = 0.5;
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
    const dpr = Math.max(1, Math.min(3, devicePixelRatio || 1));
    this.dpr = dpr;
    this.cv.width = this.cv.height = Math.round(size * dpr);
    this.cv.style.width = this.cv.style.height = size + "px";
    this.n = gridFor(size);
    // a dot: a bit under a third of the spacing between neighbours on the sheet
    const spacing = (size * BALL * 2 * REACH) / this.n;
    this.dot = Math.max(0.45 / dpr, spacing * 0.3);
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
    this.#draw();
    this.raf = requestAnimationFrame(t => this.#frame(t));
  }

  #draw() {
    const { g, size, dpr, p, t, n } = this;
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
    const R = size * BALL * (1 + 0.05 * p.swell * phrase);
    const cx = size / 2, cy = size * 0.48;
    // thinking: it breathes, lifting off the ball and settling back (eased, so it hangs at the top a moment)
    const breath = 0.5 - 0.5 * Math.cos(t * 1.4);
    const w = Math.max(0, Math.min(1, p.wrap - p.lift * breath * breath));
    // the view: turned about the vertical, then tipped so we look down on it a little
    const cs = Math.cos(this.spin), sn = Math.sin(this.spin), tc = Math.cos(0.42), ts = Math.sin(0.42);
    const on = new Path2D(), off = new Path2D(), r = this.dot;

    for (let j = 0; j < n; j++) {
      const v = (j + 0.5) / n * 2 - 1;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n * 2 - 1;
        // ---- where this bit of cloth sits: wrapped over the ball, or flat above it. It's round: no corners
        const rho = Math.hypot(u, v);
        if (rho > 1) continue;
        const phi = Math.atan2(v, u), cphi = Math.cos(phi), sphi = Math.sin(phi);
        const th = rho * REACH * (1 + 0.035 * Math.sin(phi * 5 + 1.3));   // down from the top (the hem a little uneven)
        // smooth over the top; past the widest point the spare cloth gathers into folds, deepest at the hem
        let gather = Math.max(0, Math.min(1, (th - 1.15) / (REACH - 1.15)));
        gather = gather * gather * (3 - 2 * gather);
        const fa = phi * FOLDS + 0.6 + gather * 0.8;                      // (the folds twist a touch as they go)
        const out = 1 + gather * (0.05 + PLEAT * Math.sin(fa));
        const st = Math.sin(th), ct = Math.cos(th);
        const dx = st * cphi * out, dy = -ct * out, dz = st * sphi * out;
        // its normal: the ball's, tipped round it by the fold's slope
        const slope = gather * PLEAT * FOLDS * Math.cos(fa) * 0.35;
        let nx = st * cphi - sphi * slope, ny = -ct, nz = st * sphi + cphi * slope;
        // flat: a disc of cloth floating just above the ball
        const fx = u * 1.15, fy = -1.18, fz = v * 1.15;
        let x = fx + (dx - fx) * w, y = fy + (dy - fy) * w, z = fz + (dz - fz) * w;
        nx = nx * w; ny = -1 + (ny + 1) * w; nz = nz * w;
        // a wave through the cloth (and the voice's tremble), pushed along the surface's normal
        const wave = p.wave * 0.05 * Math.sin(rho * 9 - t * 3.2 + phi) + p.tremble * level * 0.04 * Math.sin(u * 23 + v * 19 + t * 14);
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        x += nx * wave; y += ny * wave; z += nz * wave;
        // ---- into view: turn, then tip
        const x1 = x * cs + z * sn, z1 = -x * sn + z * cs;
        const y2 = y * tc + z1 * ts;
        const mx = nx * cs + nz * sn, mz = -nx * sn + nz * cs;
        const my2 = ny * tc + mz * ts, mz2 = -ny * ts + mz * tc;
        // the side of the cloth facing away is hidden (it's one sheet over a solid ball)
        if (mz2 < -0.02) continue;
        // ---- lit: the light on the cloth, a little extra on a wave's crest; dimmer toward the edges
        let lit = Math.max(0, mx * L[0] + my2 * L[1] + mz2 * L[2]);
        lit = lit * (0.55 + 0.45 * mz2) + 0.25 * wave * 6 * (p.wave + p.tremble);
        lit += 0.2 * mz2 * mz2;   // a soft fill from the front, so the shadowed underside still shows a scatter (the ball stays whole)
        lit = Math.min(0.98, lit * 1.25);
        const px = cx + x1 * R, py = cy + y2 * R;
        const to = lit > BAYER[(j & 7) * 8 + (i & 7)] ? on : off;
        to.moveTo(px + r, py); to.arc(px, py, r, 0, 6.2832);
      }
    }
    g.fillStyle = `rgba(${col},${size <= 32 ? 0.08 : 0.13})`;
    g.fill(off);
    g.fillStyle = `rgba(${col},0.82)`;   // a touch under full, so the lit dots sit softer on the dark
    g.fill(on);
  }
}
