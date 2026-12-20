import { ClothDrop } from "./cloth-drop";
import { snapshot } from "./snapshot";

/*
 * folder-engine.js — a folder made of black fabric, with papers in it.
 *
 * It opens like a folder: the front tips forward on its bottom edge (wider
 * at the top as it comes toward you), the back leans away a touch, and the
 * papers rise out and fan. Point at it and the front gives a little and the
 * papers peek up; click it (or pull the front down) and it opens. A pull let
 * go past halfway opens it; short of that it closes again.
 *
 * The front is cloth to the touch. Under the pointer it dents a little; press
 * and drag and the cloth under your finger comes with it, drawn into a
 * single fold behind it, until it slips; let go and it springs
 * back; and when it swings
 * open or shut the cloth goes on moving a moment after the panel stops. That
 * part is drawn in WebGL: a mesh textured with a picture of the front itself
 * (its real CSS, see snapshot.js), tipped exactly as the CSS tips it, lit
 * like the folded map, every term measured against a flat sheet, so once the
 * cloth is still it's handed back to the real front without a seam.
 *
 * Markup (inside root, .fdr):
 *   .fdr-body (the bottom's fade and blur) > .fdr-frame (the perspective) >
 *     .fdr-back > svg.fdr-rim, svg.fdr-seam   the back, with its tab (clipped to the outline drawn here)
 *     .fdr-file …                              the papers, back to front
 *     .fdr-shade                               the shadow the front casts inside the folder
 *     .fdr-front > svg.fdr-seam                the front
 *     canvas.fdr-canvas                        the front, as cloth
 * Sets on root: data-open while it's open; --fdr-o (how open, 0–1) and
 * --fdr-edge (the front's top edge, px from the top, as seen).
 */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;
const f2 = v => Math.round(v * 100) / 100;

export class Folder {
  static HZ = 120;
  static P = 640;          // the folder's perspective, px (matches .fdr-frame's perspective)
  static OPEN = 36;        // how far the front tips forward, open (deg)
  static LEAN = 6;         // how far the back leans away, open (deg)
  static HOVER = 0.2;      // how far it gives when pointed at (0 shut – 1 open)
  static TAB = 0.42;       // the tab's width, a share of the folder's
  static TAB_H = 0.1;      // its height, a share of the folder's
  static SEAM = 7;         // how far in the stitching runs from the edge, px
  static PAD = 60;         // the cloth canvas's room round the folder, px
  static CELL = 5;         // the cloth mesh's spacing, px

  /** The back's outline (a tab on the left, sloping down to the top edge), inset by i px for its seam. */
  static outline(W, H, i = 0) {
    const r0 = Math.min(14, W * 0.07, H * 0.09), r = Math.max(2, r0 - i * 0.6), t = Math.round(H * Folder.TAB_H);
    // the slope, inset: moved down by i, and back as far as its steepest part (slope m = 2t/sw) needs to stay i from the edge too
    const sw = Math.max(14, W * 0.1), k = sw * 0.5, m = (2 * t) / sw;
    const tw = W * Folder.TAB - (m > 0 ? (i * (Math.hypot(1, m) - 1)) / m : 0);
    const L = i, T = i, R = W - i, B = H - i, Tb = t + i;
    return `M${f2(L)} ${f2(T + r)}A${f2(r)} ${f2(r)} 0 0 1 ${f2(L + r)} ${f2(T)}H${f2(tw)}` +
      `C${f2(tw + k)} ${f2(T)} ${f2(tw + sw - k)} ${f2(Tb)} ${f2(tw + sw)} ${f2(Tb)}` +
      `H${f2(R - r)}A${f2(r)} ${f2(r)} 0 0 1 ${f2(R)} ${f2(Tb + r)}V${f2(B - r)}A${f2(r)} ${f2(r)} 0 0 1 ${f2(R - r)} ${f2(B)}` +
      `H${f2(L + r)}A${f2(r)} ${f2(r)} 0 0 1 ${f2(L)} ${f2(B - r)}Z`;
  }

  /** A rounded box, inset by i px (the front's seam). */
  static box(W, H, i, r) {
    const L = i, T = i, R = W - i, B = H - i;
    return `M${f2(L)} ${f2(T + r)}A${r} ${r} 0 0 1 ${f2(L + r)} ${f2(T)}H${f2(R - r)}A${r} ${r} 0 0 1 ${f2(R)} ${f2(T + r)}` +
      `V${f2(B - r)}A${r} ${r} 0 0 1 ${f2(R - r)} ${f2(B)}H${f2(L + r)}A${r} ${r} 0 0 1 ${f2(L)} ${f2(B - r)}Z`;
  }

  /**
   * @param {HTMLElement} root
   * @param {{ open?: boolean, onOpenChange?: (open: boolean) => void }} [options]
   */
  constructor(root, { open = false, onOpenChange } = {}) {
    Object.assign(this, { root, onOpenChange });
    this.frameEl = root.querySelector(".fdr-frame");
    this.backEl = root.querySelector(".fdr-back");
    this.frontEl = root.querySelector(".fdr-front");
    this.canvas = root.querySelector(".fdr-canvas");
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");

    this.open = !!open;
    this.o = this.open ? 1 : 0; this.ov = 0;     // how open (0 shut, 1 open), and its speed
    this.hover = false;
    this.grab = null;
    this.papers = [];
    // the cloth: where the pointer is on the front (local px, followed smoothly), how much
    // it's resting on it, pressing, pulling, and the wobble left over from a swing
    this.px = 0; this.py = 0; this.pvx = 0; this.pvy = 0; this.tx = 0; this.ty = 0;
    this.hv = 0; this.hvv = 0; this.on = false;
    this.pr = 0; this.prv = 0;
    // the grip: where the cloth was taken hold of (local px), and how far it's been dragged from there
    this.ax = 0; this.ay = 0; this.gx = 0; this.gy = 0; this.gvx = 0; this.gvy = 0; this.gtx = 0; this.gty = 0;
    this.wb = 0; this.wbv = 0;
    this.tex = null;
    this.raf = 0;
    this.frame = this.frame.bind(this);
    this.#readFiles();
    for (const p of this.papers) Object.assign(p, this.#pose(p, this.o));

    root.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") { this.hover = true; this.#warm(true); this.#kick(); } });
    root.addEventListener("pointerleave", () => { this.hover = false; this.on = false; this.#kick(); });
    root.addEventListener("pointermove", e => this.#move(e));
    root.addEventListener("pointerdown", e => this.#down(e));
    root.addEventListener("pointerup", e => this.#up(e));
    root.addEventListener("pointercancel", e => this.#up(e, true));
    root.addEventListener("lostpointercapture", e => this.#up(e, true));
    root.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.toggle(); }
      else if (e.key === "Escape" && this.open) { e.preventDefault(); this.setOpen(false); }
    });
    // focused from the keyboard it gives as if pointed at (it has no ring)
    root.addEventListener("focusin", () => { this.focused = root.matches(":focus-visible"); this.#warm(true); this.#kick(); });
    root.addEventListener("focusout", () => { this.focused = false; this.#kick(); });
    new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) this.#warm(); }, { rootMargin: "200px" }).observe(root);
    new ResizeObserver(() => { this.#outline(); this.#readFiles(); this.#warm(); this.#kick(); }).observe(root);
    new MutationObserver(() => { this.#readFiles(); this.#kick(); }).observe(this.frameEl, { childList: true });
    new MutationObserver(() => this.#warm())
      .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    this.#outline();
    this.#status();
    this.#show(false);
  }

  get isOpen() { return this.open; }

  toggle() { this.setOpen(!this.open); }

  setOpen(open, quiet = false) {
    open = !!open;
    if (open === this.open) return;
    this.open = open;
    this.#status();
    this.#warm(true);
    this.#kick();
    if (!quiet) this.onOpenChange?.(open);
  }

  set({ onOpenChange } = {}) { if (onOpenChange !== undefined) this.onOpenChange = onOpenChange; }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.warmT);
    if (this.gl) {
      if (this.tex?.tex) this.gl.deleteTexture(this.tex.tex);
      this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }

  // ------------------------------------------------------------ input

  /** The pointer on the front, in its own px (as it lies flat). */
  #local(e) {
    const r = this.frameEl.getBoundingClientRect(), f = this.frontEl;
    return { x: e.clientX - r.left - f.offsetLeft, y: e.clientY - r.top - f.offsetTop };
  }

  #aim(e) {
    const { x, y } = this.#local(e), f = this.frontEl;
    this.tx = clamp(x, 0, f.offsetWidth); this.ty = clamp(y, 0, f.offsetHeight);
    this.on = x > -6 && x < f.offsetWidth + 6 && y > -10 && y < f.offsetHeight + 6;
    if (!this.seen) { this.px = this.tx; this.py = this.ty; this.seen = true; }
  }

  #move(e) {
    const g = this.grab;
    if (e.pointerType === "mouse" || g) this.#aim(e);
    if (!g || e.pointerId !== g.id) { this.#kick(); return; }
    // the cloth under the finger comes with it, a little less the further it goes; too far and it slips
    let rx = this.tx - this.ax, ry = this.ty - this.ay, rl = Math.hypot(rx, ry);
    const SLIP = 64;
    if (rl > SLIP) { const k = 1 - SLIP / rl; this.ax += rx * k; this.ay += ry * k; rx *= SLIP / rl; ry *= SLIP / rl; rl = SLIP; }
    this.gtx = rx * 34 / (34 + rl); this.gty = ry * 34 / (34 + rl);
    const dy = e.clientY - g.y0;
    if (!g.moved && Math.hypot(e.clientX - g.x0, dy) < 5) { this.#kick(); return; }
    if (!g.moved) { g.moved = true; this.root.setPointerCapture?.(e.pointerId); }
    // the front tips with the hand (all the way to start with, then less and less past open)
    const raw = g.o0 + dy / (g.fh * 0.9);
    const o = raw > 1 ? 1 + 0.2 * (1 - Math.exp(-(raw - 1) * 2.5)) : Math.max(-0.05, raw);
    const t = e.timeStamp;
    if (g.t != null && t > g.t) g.v = mix(g.v, (o - this.o) / ((t - g.t) / 1000), 0.5);
    g.t = t;
    this.o = o;
    this.#kick();
  }

  #down(e) {
    if (e.button !== 0 || this.grab) return;
    this.seen = false;
    this.#aim(e);
    this.ax = this.tx; this.ay = this.ty; this.gtx = this.gty = 0;
    this.grab = { id: e.pointerId, x0: e.clientX, y0: e.clientY, o0: this.open ? 1 : this.o, fh: this.frontEl.offsetHeight, v: 0, t: null, moved: false };
    this.#warm(true);
    this.#kick();
  }

  #up(e, cancel = false) {
    const g = this.grab;
    if (!g || e.pointerId !== g.id) return;
    this.grab = null;
    this.gtx = this.gty = 0;     // let go: the cloth springs back
    if (e.pointerType !== "mouse") this.on = false;
    if (!g.moved) {
      if (!cancel) this.toggle();
      else this.#kick();
      return;
    }
    // let go: open past halfway (or flicked open), shut otherwise
    const open = this.o + g.v * 0.1 > 0.5;
    this.ov = clamp(g.v, -10, 10);
    if (open !== this.open) this.setOpen(open);
    else this.#kick();
  }

  #status() {
    this.root.toggleAttribute("data-open", this.open);
    this.root.setAttribute("aria-expanded", String(this.open));
  }

  // ------------------------------------------------------------ motion

  /** Where a paper goes, for how open the folder is: fanned out above it, open; peeking up, pointed at. */
  #pose(p, o) {
    const { W, H } = this.size;
    const s = p.n > 1 ? (p.i / (p.n - 1)) * 2 - 1 : 0, mid = 1 - Math.abs(s);
    // the back papers come out a moment before the front ones
    const a = smooth((o - 0.1 - 0.12 * (p.n - 1 - p.i) / Math.max(1, p.n - 1)) / 0.65);
    const hv = this.hover || this.grab || this.focused ? 1 : 0;
    return {
      lift: mix(hv * H * (0.05 + 0.03 * mid), H * (0.11 + 0.06 * mid), a),
      turn: mix(hv * s * 1.4, s * 5.5, a),
      shift: mix(hv * s * W * 0.008, s * W * 0.045, a),
    };
  }

  #kick() {
    if (this.raf || this.dead) return;
    this.last = performance.now();
    this.acc = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  frame(now) {
    this.raf = 0;
    if (this.dead) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const h = 1 / Folder.HZ, spring = (x, v, to, w, z) => { v += (w * w * (to - x) - 2 * z * w * v) * h; return [x + v * h, v]; };
    const target = this.open ? 1 : this.hover || this.focused ? Folder.HOVER : 0;
    const fh = this.frontEl.offsetHeight || 100;
    if (this.reduce.matches) {
      // no motion: straight to where it's going, and no cloth
      if (!this.grab) { this.o = target; this.ov = 0; }
      for (const p of this.papers) { Object.assign(p, this.#pose(p, this.o)); p.lv = p.tv = p.sv = 0; }
      this.hv = this.pr = this.wb = this.gx = this.gy = 0; this.hvv = this.prv = this.wbv = this.gvx = this.gvy = 0;
    } else {
      this.acc += dt;
      while (this.acc >= h) {
        this.acc -= h;
        // the front: a firm hinge, settling with the smallest give
        const ov0 = this.ov;
        if (!this.grab) [this.o, this.ov] = spring(this.o, this.ov, target, this.open ? 12 : 14, this.open ? 0.7 : 0.82);
        for (const p of this.papers) {
          const to = this.#pose(p, this.o), w = 13 + 2 * p.i;
          [p.lift, p.lv] = spring(p.lift, p.lv, to.lift, w, 0.66);
          [p.turn, p.tv] = spring(p.turn, p.tv, to.turn, w, 0.66);
          [p.shift, p.sv] = spring(p.shift, p.sv, to.shift, w, 0.7);
        }
        // the cloth: it follows the pointer with a little lag, gives under it, springs back
        // from a press with a bounce, and the panel's swing carries on into it (its inertia)
        [this.px, this.pvx] = spring(this.px, this.pvx, this.tx, 16, 0.9);
        [this.py, this.pvy] = spring(this.py, this.pvy, this.ty, 16, 0.9);
        [this.hv, this.hvv] = spring(this.hv, this.hvv, this.on && (this.hover || this.grab) ? 1 : 0, 12, 0.8);
        [this.pr, this.prv] = spring(this.pr, this.prv, this.grab ? 1 : 0, 20, this.grab ? 0.75 : 0.32);
        [this.gx, this.gvx] = spring(this.gx, this.gvx, this.gtx, 18, this.grab ? 0.85 : 0.3);
        [this.gy, this.gvy] = spring(this.gy, this.gvy, this.gty, 18, this.grab ? 0.85 : 0.3);
        if (!this.grab) this.wbv -= (this.ov - ov0) * 9 * (fh / 120);
        [this.wb, this.wbv] = spring(this.wb, this.wbv, 0, 13, 0.14);
      }
    }
    let still = !this.grab && Math.abs(this.o - target) < 0.002 && Math.abs(this.ov) < 0.01;
    for (const p of this.papers) {
      const to = this.#pose(p, this.o);
      if (Math.abs(p.lift - to.lift) > 0.05 || Math.abs(p.lv) > 0.3 || Math.abs(p.turn - to.turn) > 0.02 || Math.abs(p.shift - to.shift) > 0.05) still = false;
    }
    // the cloth is still once nothing's on it and the wobble's died away
    const lively = this.hv > 0.004 || this.pr > 0.003 || Math.abs(this.hvv) > 0.02 || Math.abs(this.prv) > 0.02 ||
      Math.hypot(this.gx, this.gy) > 0.05 || Math.hypot(this.gvx, this.gvy) > 0.5 || Math.abs(this.wb) > 0.03 || Math.abs(this.wbv) > 0.4;
    // (and it's settled, nothing left to draw, once each spring is where it's going)
    const hvT = this.on && (this.hover || this.grab) ? 1 : 0, prT = this.grab ? 1 : 0;
    const settled = Math.abs(this.hv - hvT) < 0.004 && Math.abs(this.pr - prT) < 0.003 &&
      Math.abs(this.gx - this.gtx) < 0.05 && Math.abs(this.gy - this.gty) < 0.05 && Math.hypot(this.gvx, this.gvy) < 0.5 &&
      Math.abs(this.hvv) < 0.02 && Math.abs(this.prv) < 0.02 && Math.abs(this.wb) < 0.03 && Math.abs(this.wbv) < 0.4 &&
      Math.abs(this.px - this.tx) < 0.2 && Math.abs(this.py - this.ty) < 0.2;
    if (still) {
      this.o = target; this.ov = 0;
      for (const p of this.papers) { Object.assign(p, this.#pose(p, this.o)); p.lv = p.tv = p.sv = 0; }
    }
    if (!lively) { this.hv = this.pr = this.wb = this.gx = this.gy = 0; this.hvv = this.prv = this.wbv = this.gvx = this.gvy = 0; }
    this.#show(lively);
    if (!still || !settled) this.raf = requestAnimationFrame(this.frame);
  }

  /** Everything where it is: the front tipped, the back leaning, the papers up, the shadow under the front's edge. */
  #show(lively) {
    const o = this.o, rest = o === 0 && this.papers.every(p => p.lift === 0 && p.turn === 0 && p.shift === 0);
    for (const p of this.papers)
      p.el.style.transform = rest ? "" : `translate3d(${f2(p.shift)}px, ${f2(-p.lift)}px, 0) rotate(${p.turn.toFixed(3)}deg)`;
    const th = (o * Folder.OPEN * Math.PI) / 180;
    this.frontEl.style.transform = rest ? "" : `rotateX(${(-o * Folder.OPEN).toFixed(3)}deg)`;
    // (a lean, flat: a clipped element turned in 3D can drop out of the picture)
    const lean = clamp(o, 0, 1.2) * Folder.LEAN;
    this.backEl.style.transform = rest ? "" : `scale(${(1 - lean * 0.002).toFixed(4)}, ${(1 - lean * 0.005).toFixed(4)})`;
    // the front's top edge as seen (it comes toward you and down as it tips)
    const H = this.size.H, hf = this.frontEl.offsetHeight, P = Folder.P;
    const y = H - hf * Math.cos(th), z = hf * Math.sin(th);
    const edge = H / 2 + (y - H / 2) * (P / (P - z));
    const s = this.root.style;
    s.setProperty("--fdr-o", clamp(o, 0, 1.2).toFixed(4));
    s.setProperty("--fdr-edge", f2(edge) + "px");
    // the front as cloth, while there's something moving in it
    const cloth = lively && this.tex && !this.reduce.matches && this.#gl();
    if (cloth) { this.root.setAttribute("data-cloth", ""); this.#draw(th); }
    else if (this.root.hasAttribute("data-cloth")) { this.root.removeAttribute("data-cloth"); this.canvas.style.display = "none"; }
  }

  // ------------------------------------------------------------ the cloth

  /**
   * The front's shape, flat (x across, y down, z out of it toward you), before
   * it's tipped. Under the pointer it dents a little. Pressed, the cloth is
   * held: the bit under the finger is carried along with it (the weave
   * stretching round it) and drawn into one fold trailing behind it, with a
   * little heap ahead; let go and it springs back. And the panel's
   * leftover swing is a bulge, most at the free top edge. The sides and
   * bottom are sewn: nothing moves at them.
   */
  #shape() {
    const { NX, NY, pos: p, W, H } = this.mesh;
    const hv = this.hv, pr = Math.max(0, this.pr), wb = this.wb;
    const gx = this.gx, gy = this.gy, gl = Math.hypot(gx, gy), m = Math.min(1.2, gl / 28);
    const ex = gl > 1e-3 ? gx / gl : 0, ey = gl > 1e-3 ? gy / gl : 1;          // the drag's direction
    const ax = this.ax, ay = this.ay, Px = ax + gx, Py = ay + gy;               // where it was taken hold of, and where that's got to
    const fx = clamp(this.px, 0, W), fy = clamp(this.py, 0, H);
    const dent = 1.1 * hv + 2.2 * pr, hold2 = 2 * 30 * 30, dent2 = 2 * 22 * 22;
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const x = (i / (NX - 1)) * W, y = (j / (NY - 1)) * H, k = 3 * (j * NX + i);
        const sewn = smooth(Math.min(x, W - x) / 12) * smooth((H - y) / 12);
        // held: the cloth round the grip comes along with the finger
        const hold = Math.exp(-((x - ax) ** 2 + (y - ay) ** 2) / hold2) * sewn;
        const X = x + gx * hold, Y = y + gy * hold;
        let z = -dent * Math.exp(-((X - fx) ** 2 + (Y - fy) ** 2) / dent2);
        // one fold: drawn out behind the finger along the drag, tapering away, with a soft heap of cloth just ahead of it
        const rx = X - Px, ry = Y - Py, sp = rx * ex + ry * ey, sq = ry * ex - rx * ey;
        const along = Math.exp(-(((sp + 34) / 40) ** 2)) * smooth((8 - sp) / 14), w = 7 + 0.12 * Math.max(0, -sp);
        z += 4.2 * m * along * (Math.exp(-((sq / w) ** 2)) - 0.3 * Math.exp(-((sq / (w * 2.4)) ** 2)));
        z += 1.4 * m * Math.exp(-(((sp - 12) / 14) ** 2) - (sq / 26) ** 2);
        // the swing carried on: a bulge, free at the top
        z += wb * Math.sin((Math.PI * x) / W) * (1 - y / H) ** 1.2;
        p[k] = X; p[k + 1] = Y; p[k + 2] = z * sewn;
      }
  }

  #gl() {
    if (this.gl !== undefined) return this.gl;
    this.gl = this.canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true }) || null;
    if (this.gl) {
      try { this.#initGL(); } catch { this.gl = null; }
    }
    return this.gl;
  }

  #initGL() {
    const gl = this.gl;
    const vs = `
      attribute vec2 aP; attribute vec3 aN; attribute vec2 aUV;
      uniform vec2 uCanvas; uniform vec2 uUV;
      varying vec3 vN; varying vec2 vUV; varying float vV;
      void main() {
        gl_Position = vec4(aP.x / uCanvas.x * 2.0 - 1.0, 1.0 - aP.y / uCanvas.y * 2.0, 0.0, 1.0);
        vN = aN; vUV = aUV * uUV; vV = aUV.y;
      }`;
    // the folded map's light, on the cloth's own shape (so a flat front is exactly its
    // picture), then the shade the front takes as it tips, as its CSS draws it
    const fs = `
      precision highp float;
      uniform sampler2D uTex; uniform float uTilt;
      varying vec3 vN; varying vec2 vUV; varying float vV;
      void main() {
        vec4 c = texture2D(uTex, vUV);
        if (c.a < 0.003) discard;
        vec3 n = normalize(vN);
        vec3 K = normalize(vec3(-0.42, -0.55, 1.0)), F2 = normalize(vec3(0.6, 0.35, 0.8));
        float key = dot(n, K) - K.z, fill = dot(n, F2) - F2.z;
        vec3 Hk = normalize(K + vec3(0.0, 0.0, 1.0));
        float sheen = pow(max(dot(n, Hk), 0.0), 16.0) - pow(Hk.z, 16.0);
        float shade = clamp(1.0 + key * 1.6 + fill * 0.4, 0.3, 1.8);
        vec3 rgb = c.rgb * shade + vec3(max(0.0, sheen) * 0.22) * c.a;
        rgb *= 1.0 - mix(0.4, 0.12, vV) * uTilt;
        gl_FragColor = vec4(rgb, c.a);
      }`;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;
    const L = n => gl.getUniformLocation(prog, n);
    this.loc = {
      aP: gl.getAttribLocation(prog, "aP"), aN: gl.getAttribLocation(prog, "aN"), aUV: gl.getAttribLocation(prog, "aUV"),
      uCanvas: L("uCanvas"), uUV: L("uUV"), uTex: L("uTex"), uTilt: L("uTilt"),
    };
    this.idxBuf = gl.createBuffer(); this.uvBuf = gl.createBuffer(); this.pBuf = gl.createBuffer(); this.nBuf = gl.createBuffer();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** The front's mesh (made again when its size changes). */
  #mesh(W, H) {
    if (this.mesh?.W === W && this.mesh?.H === H) return;
    const gl = this.gl, C = Folder.CELL;
    const NX = clamp(Math.round(W / C) + 1, 4, 120), NY = clamp(Math.round(H / C) + 1, 4, 120), n = NX * NY;
    const idx = [], uv = new Float32Array(n * 2);
    for (let j = 0; j < NY - 1; j++)
      for (let i = 0; i < NX - 1; i++) {
        const a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) uv.set([i / (NX - 1), j / (NY - 1)], (j * NX + i) * 2);
    this.mesh = { W, H, NX, NY, count: idx.length, pos: new Float32Array(n * 3), bP: new Float32Array(n * 2), bN: new Float32Array(n * 3) };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pBuf); gl.bufferData(gl.ARRAY_BUFFER, this.mesh.bP.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.nBuf); gl.bufferData(gl.ARRAY_BUFFER, this.mesh.bN.byteLength, gl.DYNAMIC_DRAW);
  }

  #draw(th) {
    const gl = this.gl, t = this.tex, f = this.frontEl, pad = Folder.PAD;
    this.#mesh(t.W, t.H);
    this.#shape();
    const { NX, NY, pos: p, bP, bN } = this.mesh, n = NX * NY;

    // the canvas round the folder, on whole device pixels (so the hand-off to the front doesn't shift it)
    const R = this.frameEl.getBoundingClientRect(), W = this.size.W, H = this.size.H;
    const dpr = ClothDrop.density(W + 2 * pad, H + 2 * pad);
    const ox = ((R.left * dpr) % 1 + 1) % 1 / dpr, oy = ((R.top * dpr) % 1 + 1) % 1 / dpr;
    const pw = Math.ceil((W + 2 * pad + 1) * dpr), ph = Math.ceil((H + 2 * pad + 1) * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
    const cs = this.canvas.style;
    cs.width = pw / dpr + "px"; cs.height = ph / dpr + "px"; cs.left = -pad - ox + "px"; cs.top = -pad - oy + "px"; cs.display = "block";

    // tipped about its bottom edge as the CSS tips it, then seen in the frame's perspective
    const { P } = Folder, cx = W / 2, cy = H / 2, c = Math.cos(th), s = Math.sin(th);
    const x0 = f.offsetLeft, hinge = f.offsetTop + t.H;
    for (let k = 0; k < n; k++) {
      const x = p[3 * k], d = t.H - p[3 * k + 1], zl = p[3 * k + 2];
      const X = x0 + x, Y = hinge - d * c + zl * s, Z = d * s + zl * c;
      const q = P / (P - Math.min(Z, P * 0.8));
      bP[2 * k] = cx + (X - cx) * q + pad + ox;
      bP[2 * k + 1] = cy + (Y - cy) * q + pad + oy;
    }
    // normals of the cloth itself, flat (the tip's shade is the CSS's, below)
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const a = 3 * (j * NX + Math.max(0, i - 1)), b = 3 * (j * NX + Math.min(NX - 1, i + 1));
        const cc = 3 * (Math.max(0, j - 1) * NX + i), d = 3 * (Math.min(NY - 1, j + 1) * NX + i);
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
        const vx = p[d] - p[cc], vy = p[d + 1] - p[cc + 1], vz = p[d + 2] - p[cc + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1, o = 3 * (j * NX + i);
        bN[o] = nx / l; bN[o + 1] = ny / l; bN[o + 2] = nz / l;
      }
    gl.viewport(0, 0, pw, ph);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.uniform2f(this.loc.uCanvas, pw / dpr, ph / dpr);
    gl.uniform2f(this.loc.uUV, ...t.uv);
    gl.uniform1f(this.loc.uTilt, clamp(this.o, 0, 1.2) * 0.85 * (t.tilt ?? 1));
    gl.uniform1i(this.loc.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    const attr = (buf, loc, size, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      if (data) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    attr(this.pBuf, this.loc.aP, 2, bP);
    attr(this.nBuf, this.loc.aN, 3, bN);
    attr(this.uvBuf, this.loc.aUV, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.idxBuf);
    gl.drawElements(gl.TRIANGLES, this.mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  // ------------------------------------------------------------ the front's picture

  #key() {
    const theme = this.root.closest("[data-theme]")?.getAttribute("data-theme") || document.documentElement.className;
    const f = this.frontEl;
    return [theme, getComputedStyle(f).backgroundColor, ClothDrop.density(f.offsetWidth, f.offsetHeight).toFixed(2),
      f.offsetWidth + "x" + f.offsetHeight, f.innerHTML].join(":");
  }

  /** Make the front's picture, if it's out of date (a moment later, unless it's needed now). */
  #warm(now = false) {
    clearTimeout(this.warmT);
    this.warmT = setTimeout(() => this.#picture(), now ? 0 : 150);
  }

  async #picture() {
    if (this.dead || this.reduce.matches || !this.#gl()) return;
    const key = this.#key();
    if (this.tex?.key === key || this.jobKey === key) return;
    this.jobKey = key;
    const f = this.frontEl;
    try {
      const cv = await snapshot(f, this.root);
      if (this.dead || this.jobKey !== key) return;
      const gl = this.gl, tex = this.tex?.tex || gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const tilt = parseFloat(getComputedStyle(this.root).getPropertyValue("--fdr-tilt"));
      this.tex = { key, tex, uv: [cv.cw / cv.width, cv.ch / cv.height], W: f.offsetWidth, H: f.offsetHeight, tilt: Number.isFinite(tilt) ? tilt : 1 };
      this.#kick();
    } catch { /* no picture: the front stays plain CSS */ } finally {
      if (this.jobKey === key) this.jobKey = null;
    }
  }

  // ------------------------------------------------------------ layout

  /** The papers, back to front. */
  #readFiles() {
    this.size = { W: this.frameEl.offsetWidth || 1, H: this.frameEl.offsetHeight || 1 };
    const els = [...this.frameEl.querySelectorAll(".fdr-file")];
    this.papers = els.map((el, i) => {
      const was = this.papers.find(p => p.el === el);
      return { lift: 0, turn: 0, shift: 0, lv: 0, tv: 0, sv: 0, ...was, el, i, n: els.length };
    });
  }

  /** The back's outline and both seams, drawn to their sizes. */
  #outline() {
    const W = this.backEl.offsetWidth, H = this.backEl.offsetHeight;
    if (!W || !H) return;
    const clip = `path("${Folder.outline(W, H)}")`;
    if (this.backEl.style.clipPath !== clip) this.backEl.style.clipPath = clip;
    const seam = (el, d) => {
      for (const p of el.querySelectorAll(".fdr-seam path")) if (p.getAttribute("d") !== d) p.setAttribute("d", d);
    };
    seam(this.backEl, Folder.outline(W, H, Folder.SEAM));
    const rim = this.backEl.querySelector(".fdr-rim path"), rd = Folder.outline(W, H, 0.75);
    if (rim && rim.getAttribute("d") !== rd) rim.setAttribute("d", rd);
    const fw = this.frontEl.offsetWidth, fh = this.frontEl.offsetHeight;
    if (fw && fh) seam(this.frontEl, Folder.box(fw, fh, Folder.SEAM, 7));
    // the blur's ramps, the body's size
    const body = this.frameEl.parentElement;
    for (const r of this.root.querySelectorAll(".fdr-ramp")) {
      if (r.getAttribute("width") !== String(body.offsetWidth)) r.setAttribute("width", body.offsetWidth);
      if (r.getAttribute("height") !== String(body.offsetHeight)) r.setAttribute("height", body.offsetHeight);
    }
  }
}
