/*
 * goo-range-engine.js — from goo-sliders.js (styles in components/fabricui/goo-range.css).
 *
 *   new GooRange(el, { min, max, step, values: [lo, hi], format, onChange })
 *     Two knobs on one bar; each knob melts into the bar between them, and
 *     when they meet they fuse into a single drop.
 * Its liquid parts sit in one layer under the #fabric-goo filter (blur, then a hard
 * alpha cut), so shapes that touch flow into each other. Everything moves on
 * springs, every frame. Keyboard: arrows (Shift ×10), Page Up/Down, Home/End.
 */
import { GooKit } from "./goo";

export class GooRange {
  /**
   * @param {HTMLElement} root the .gr element
   * @param {{ min?: number, max?: number, step?: number, values?: number[], format?: (v: number) => string, onChange?: (values: number[]) => void }} [options]
   */
  constructor(root, { min = 0, max = 100, step = 1, values = [20, 80], format = v => String(v), onChange } = {}) {
    Object.assign(this, { root, min, max, step, format, onChange });
    this.track = root.querySelector(".gr__track");
    this.fill = root.querySelector(".gr__fill");
    this.knobs = [...root.querySelectorAll(".gr__knob")];
    this.handles = [...root.querySelectorAll(".gr__handle")];
    this.values = values.slice();
    this.W = this.track.clientWidth;
    this.k = this.values.map(v => ({ x: this.#xOf(v), v: 0 }));
    this.t = this.k.map(s => s.x);
    this.sw = [{ x: 0, v: 0 }, { x: 0, v: 0 }];
    this.held = -1;
    GooKit.loop(this, dt => this.#frame(dt));
    root.addEventListener("pointerdown", e => this.#down(e));
    this.handles.forEach((h, i) => h.addEventListener("keydown", e => {
      const v = GooKit.key(e, this.values[i], min, max, step);
      if (v === undefined) return;
      e.preventDefault();
      this.#set(i, v);
      this.t[i] = this.#xOf(this.values[i]);
      this.kick();
    }));
    new ResizeObserver(() => { this.W = this.track.clientWidth; this.t = this.values.map(v => this.#xOf(v)); this.kick(); }).observe(this.track);
    this.#aria();
    this.#draw();
  }

  #xOf(v) { return ((v - this.min) / (this.max - this.min)) * this.W; }
  #vOf(x) { return Math.round((this.min + (x / this.W) * (this.max - this.min)) / this.step) * this.step; }

  #set(i, v) {
    // the two knobs may meet, never pass
    const lo = i === 0 ? this.min : this.values[0], hi = i === 0 ? this.values[1] : this.max;
    v = Math.min(hi, Math.max(lo, v));
    if (v === this.values[i]) return;
    this.values[i] = v;
    this.#aria();
    this.onChange?.(this.values.slice());
  }

  #aria() {
    this.handles.forEach((h, i) => {
      h.setAttribute("aria-valuenow", this.values[i]);
      h.setAttribute("aria-valuetext", this.format(this.values[i]));
      h.setAttribute("aria-valuemin", i === 0 ? this.min : this.values[0]);
      h.setAttribute("aria-valuemax", i === 0 ? this.values[1] : this.max);
    });
  }

  #down(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const r = this.track.getBoundingClientRect(), px = e.clientX - r.left;
    // the nearer knob; when they're together, whichever side you pull toward
    const d0 = Math.abs(px - this.k[0].x), d1 = Math.abs(px - this.k[1].x);
    let i = d0 < d1 ? 0 : d1 < d0 ? 1 : px < this.k[0].x ? 0 : 1;
    if (Math.abs(this.values[0] - this.values[1]) < 1e-9) i = -1;   // decide on the first move
    this.root.setPointerCapture(e.pointerId);
    const x0 = px;
    const to = ev => {
      const x = Math.min(this.W, Math.max(0, ev.clientX - r.left));
      if (i < 0) { if (Math.abs(x - x0) < 2) return; i = x < x0 ? 0 : 1; this.#hold(i); }
      this.#set(i, this.#vOf(x));
      // it glides toward the pointer, but not past the other knob
      this.t[i] = i === 0 ? Math.min(x, this.k[1].x) : Math.max(x, this.k[0].x);
      this.kick();
    };
    if (i >= 0) this.#hold(i);
    to(e);
    const move = ev => to(ev);
    const up = () => {
      if (i >= 0) { this.t[i] = this.#xOf(this.values[i]); }
      this.held = -1;
      this.root.removeAttribute("data-active");
      this.kick();
      this.root.removeEventListener("pointermove", move);
      this.root.removeEventListener("pointerup", up);
      this.root.removeEventListener("pointercancel", up);
    };
    this.root.addEventListener("pointermove", move);
    this.root.addEventListener("pointerup", up);
    this.root.addEventListener("pointercancel", up);
  }

  #hold(i) {
    this.held = i;
    this.handles[i].focus({ preventScroll: true });
    this.root.setAttribute("data-active", "");
  }

  #frame(dt) {
    let still = true;
    this.k.forEach((s, i) => {
      const sw = this.held === i ? 1 : 0;
      if (GooKit.reduced()) { s.x = this.t[i]; s.v = 0; this.sw[i].x = sw; }
      else { GooKit.spring(s, this.t[i], 32, 1, dt); GooKit.spring(this.sw[i], sw, 24, 0.6, dt); }
      still = still && GooKit.still(s, this.t[i]) && GooKit.still(this.sw[i], sw);
    });
    this.#draw();
    return !still;
  }

  #draw() {
    const [a, b] = this.k.map(s => s.x);
    this.fill.style.transform = `translateX(${a.toFixed(2)}px) scaleX(${Math.max(0, b - a).toFixed(2)})`;
    this.knobs.forEach((k, i) => {
      k.style.transform = `translateX(${this.k[i].x.toFixed(2)}px) scale(${(1 + 0.16 * this.sw[i].x).toFixed(4)})`;
      this.handles[i].style.transform = `translateX(${this.k[i].x.toFixed(2)}px)`;
    });
  }

  /** new values from outside (a controlled component): glides there, no onChange */
  set(values) {
    const lo = Math.min(this.max, Math.max(this.min, values[0]));
    const hi = Math.min(this.max, Math.max(lo, values[1]));
    this.values = [lo, hi];
    this.#aria();
    this.t = this.values.map(v => this.#xOf(v));
    this.kick();
  }

  /** stop (the component is leaving the page) */
  destroy() { this.stop(); }
}
