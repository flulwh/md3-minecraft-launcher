/*
 * textarea-grip.js — the corner grip that resizes a Textarea.
 *
 * Drag it and the box's height follows the pointer 1:1. Past the box's
 * min/max height it gives like rubber, and springs back when let go.
 * A double-tap (or double-click) springs it back to the height it started at.
 *
 * The grip's three dots are goo (a small blur + alpha threshold, like
 * goo.js): grabbing pinches them into one drop, dragging stretches the drop
 * out behind the corner (each dot lags on its own spring), and letting go
 * pops it back into three dots with a little wobble.
 */

const MIN = 60, MAX = 360;       // the box's height range when its CSS doesn't set min-/max-height
const RUBBER = [20, 48];         // how far past the min / the max the box can be pushed (it never quite gets there)
const DOUBLE_TAP = 350;          // ms between two still presses that count as a double-tap
const REST = [[14, 8], [14, 14], [8, 14]];        // the dots at rest, in the 20×20 grip
const PINCH = [[13.4, 11.6], [13.4, 13.4], [11.6, 13.4]]; // ...and pinched together while held
const R_REST = 1.9, R_HELD = 2.5; // dot radius at rest / while held
const LAG = [0, 0.55, 1];         // how much each dot trails the corner (0 = stuck to it)
const LAG_K = [620, 420, 280];    // ...and how stiffly it catches up
const LAG_MAX = [-11, 3];         // how far a dot may trail: up (dragging down), and down (it'd leave the box)

const rubber = (d, c) => (1 - 1 / ((d * 0.55) / c + 1)) * c;

/** One step of a damped spring toward `to`. `ratio` < 1 overshoots a little. */
function spring(s, to, k, ratio, dt) {
  const c = 2 * Math.sqrt(k) * ratio;
  s.v += (k * (to - s.x) - c * s.v) * dt;
  s.x += s.v * dt;
}
const still = (s, to) => Math.abs(s.v) < 0.01 && Math.abs(s.x - to) < 0.01;

export class TextareaGrip {
  /**
   * @param {HTMLTextAreaElement} textarea  the box to resize
   * @param {HTMLElement} grip              the corner grip; holds an <svg> with three <circle>s
   */
  constructor(textarea, grip) {
    this.t = textarea;
    this.grip = grip;
    this.dots = [...grip.querySelectorAll("circle")];
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.h = { x: 0, v: 0 };            // the box's height, while it springs back
    this.hTo = null;                    // ...to here (null: not springing)
    this.held = { x: 0, v: 0 };         // 0 = dots apart, 1 = pinched
    this.lag = LAG.map(() => ({ x: 0, v: 0 })); // each dot's trail, in px along y
    this.drag = null;
    this.tap = 0;                       // when the last still press ended (for the double-tap)
    this.raf = 0;
    this.last = 0;

    grip.addEventListener("pointerdown", e => this.#down(e));
    grip.addEventListener("pointermove", e => this.#move(e));
    grip.addEventListener("pointerup", e => this.#up(e));
    grip.addEventListener("pointercancel", e => this.#up(e));
    grip.addEventListener("lostpointercapture", e => this.#up(e));
    // a click inside a <label> would otherwise focus the textarea
    grip.addEventListener("click", e => e.preventDefault());
  }

  #limits() {
    const s = getComputedStyle(this.t);
    const min = parseFloat(s.minHeight), max = parseFloat(s.maxHeight);
    return [min > 0 ? min : MIN, max > 0 ? max : MAX];
  }

  /** The height the box has with no height of ours on it. */
  #natural() {
    if (this.naturalH) return this.naturalH;
    const prev = this.t.style.height;
    this.t.style.height = "";
    this.naturalH = this.t.offsetHeight;
    this.t.style.height = prev;
    return this.naturalH;
  }

  #set(h) {
    const dh = h - (this.cur ?? h);
    this.cur = h;
    this.t.style.height = h + "px";
    // the corner moved; the dots stay where they were and catch up on their springs
    if (!this.reduce.matches) this.lag.forEach((l, i) => {
      l.x = Math.max(LAG_MAX[0], Math.min(LAG_MAX[1], l.x - dh * LAG[i]));
    });
  }

  #down(e) {
    if (e.button !== 0 || this.t.disabled) return;
    e.preventDefault();
    this.naturalH ??= this.t.offsetHeight;
    // (Chrome doesn't fire dblclick on a captured pointer: count the taps here)
    if (performance.now() - this.tap < DOUBLE_TAP) { this.tap = 0; this.#springTo(this.#natural()); return; }
    // a real hand only: a scripted drag (a demo playing itself) leaves the visitor's pointer and cursor alone
    const real = e.isTrusted;
    if (real) this.grip.setPointerCapture(e.pointerId);
    this.cur = this.t.getBoundingClientRect().height;
    this.hTo = null;
    this.drag = { id: e.pointerId, y0: e.clientY, h0: this.cur, real };
    this.grip.setAttribute("data-held", "");
    if (real) { this.cursor = document.documentElement.style.cursor; document.documentElement.style.cursor = "ns-resize"; }
    this.#kick();
  }

  #move(e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const [min, max] = this.#limits();
    const raw = this.drag.h0 + (e.clientY - this.drag.y0);
    if (Math.abs(e.clientY - this.drag.y0) > 3) this.drag.moved = true;
    this.#set(raw < min ? min - rubber(min - raw, RUBBER[0]) : raw > max ? max + rubber(raw - max, RUBBER[1]) : raw);
    this.#kick();
  }

  #up(e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.tap = this.drag.moved ? 0 : performance.now();
    if (this.drag.real) document.documentElement.style.cursor = this.cursor;
    this.drag = null;
    this.grip.removeAttribute("data-held");
    const [min, max] = this.#limits();
    if (this.cur < min || this.cur > max) this.#springTo(Math.max(min, Math.min(max, this.cur)));
    this.#kick();
  }

  #springTo(h) {
    this.cur ??= this.t.getBoundingClientRect().height;
    if (this.reduce.matches) { this.#set(h); return; }
    this.h = { x: this.cur, v: 0 };
    this.hTo = h;
    this.#kick();
  }

  #kick() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.#tick);
  }

  #tick = now => {
    const dt = Math.min((now - this.last) / 1000, 1 / 30);
    this.last = now;
    const reduce = this.reduce.matches;
    let moving = false;

    if (this.hTo !== null) {
      spring(this.h, this.hTo, 380, 1, dt);
      if (still(this.h, this.hTo)) { this.h.x = this.hTo; this.hTo = null; } else moving = true;
      this.#set(this.h.x);
    }

    const heldTo = this.drag ? 1 : 0;
    if (reduce) this.held = { x: heldTo, v: 0 };
    else { spring(this.held, heldTo, 420, 0.5, dt); if (!still(this.held, heldTo)) moving = true; }

    this.lag.forEach((l, i) => {
      if (reduce) { l.x = 0; l.v = 0; return; }
      spring(l, 0, LAG_K[i], 0.6, dt);
      if (!still(l, 0)) moving = true;
    });

    this.#draw();
    this.raf = moving || this.drag ? requestAnimationFrame(this.#tick) : 0;
  };

  #draw() {
    const g = this.held.x;
    this.dots.forEach((c, i) => {
      const [rx, ry] = REST[i], [px, py] = PINCH[i];
      c.setAttribute("cx", (rx + (px - rx) * g).toFixed(2));
      c.setAttribute("cy", (ry + (py - ry) * g + this.lag[i].x).toFixed(2));
      c.setAttribute("r", Math.max(0.5, R_REST + (R_HELD - R_REST) * g).toFixed(2));
    });
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.drag?.real) document.documentElement.style.cursor = this.cursor;
    this.drag = null;
  }
}
