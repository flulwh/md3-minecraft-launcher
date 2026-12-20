/*
 * goo-slider-engine.js — the Goo Slider's motion, framework-free.
 * The React component (components/fabricui/goo-slider.tsx) renders the parts
 * and hands them over; this moves them, every frame, on springs.
 */
import { GooKit } from "./goo";

/**
 * GooSlider. The value is whole numbers between min and max; the picture is
 * all springs:
 *   knob x   follows the pointer, stiff and critically damped (silky, no wobble)
 *   drop x   follows the knob, looser and a little bouncy (it swings behind)
 *   lift     the drop rising out of the knob while pressed, with a little bob
 *   press    the knob swelling slightly while held
 * Keyboard: arrows ±1 (Shift ±10), Page Up/Down ±10, Home/End.
 */
export class GooSliderEngine {
  /**
   * @param {{ root: HTMLElement, track: HTMLElement, fill: HTMLElement, knob: HTMLElement, drop: HTMLElement, num: HTMLElement, handle: HTMLElement }} parts the slider's elements
   * @param {{ min?: number, max?: number, value?: number, onChange?: (value: number) => void }} [options]
   */
  constructor(parts, { min = 0, max = 100, value = 50, onChange } = {}) {
    const { root } = parts;
    Object.assign(this, parts, { min, max, onChange });
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.value = value;
    this.pressed = false;
    this.W = this.track.clientWidth;
    const x0 = this.#xOf(value);
    this.kx = { x: x0, v: 0 };      // knob
    this.dx = { x: x0, v: 0 };      // drop
    this.lift = { x: 0, v: 0 };     // 0 tucked in the knob … 1 floating above
    this.swell = { x: 0, v: 0 };    // knob size while pressed
    this.tx = x0;                    // where the knob is headed
    this.tick = this.tick.bind(this);
    this.#draw();

    this.onDown = e => this.#down(e);
    this.onKey = e => this.#key(e);
    root.addEventListener("pointerdown", this.onDown);
    this.handle.addEventListener("keydown", this.onKey);
    this.ro = new ResizeObserver(() => { this.W = this.track.clientWidth; this.tx = this.#xOf(this.value); this.#kick(); });
    this.ro.observe(this.track);
  }

  /** stop everything (call when the slider leaves the page) */
  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.keyT);
    this.ro.disconnect();
    this.root.removeEventListener("pointerdown", this.onDown);
    this.handle.removeEventListener("keydown", this.onKey);
  }

  /** new limits (keeps the value inside them) */
  setRange(min, max) {
    this.min = min; this.max = max;
    this.handle.setAttribute("aria-valuemin", min);
    this.handle.setAttribute("aria-valuemax", max);
    this.set(this.value);
  }

  /** silent: a value set from code (onChange isn't told). */
  set(v, { glide = true, silent = false } = {}) {
    v = Math.round(Math.min(this.max, Math.max(this.min, v)));
    if (v !== this.value) {
      this.value = v;
      this.handle.setAttribute("aria-valuenow", v);
      this.num.textContent = v;
      if (!silent) this.onChange?.(v);
    }
    this.tx = this.#xOf(v);
    if (!glide) { this.kx.x = this.dx.x = this.tx; this.kx.v = this.dx.v = 0; }
    this.#kick();
  }

  #xOf(v) { return ((v - this.min) / (this.max - this.min)) * this.W; }
  #vOf(x) { return this.min + (x / this.W) * (this.max - this.min); }

  #down(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.handle.focus({ preventScroll: true });
    this.root.setPointerCapture(e.pointerId);
    const r = this.track.getBoundingClientRect();
    const to = ev => {
      // the knob glides on toward the exact pointer; the value is the nearest whole number
      const x = Math.min(this.W, Math.max(0, ev.clientX - r.left));
      this.set(this.#vOf(x));
      this.tx = x;
      this.#kick();
    };
    this.pressed = true;
    this.root.setAttribute("data-active", "");
    to(e);
    const move = ev => to(ev);
    const up = () => {
      this.pressed = false;
      this.root.removeAttribute("data-active");
      this.tx = this.#xOf(this.value);   // settle exactly on the value
      this.#kick();
      this.root.removeEventListener("pointermove", move);
      this.root.removeEventListener("pointerup", up);
      this.root.removeEventListener("pointercancel", up);
    };
    this.root.addEventListener("pointermove", move);
    this.root.addEventListener("pointerup", up);
    this.root.addEventListener("pointercancel", up);
  }

  #key(e) {
    const big = (this.max - this.min) / 10;
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: big, PageDown: -big }[e.key];
    let v;
    if (step !== undefined) v = this.value + (e.shiftKey && Math.abs(step) === 1 ? step * 10 : step);
    else if (e.key === "Home") v = this.min;
    else if (e.key === "End") v = this.max;
    else return;
    e.preventDefault();
    this.set(v);
    // show the drop for a moment, as if pressed
    this.keyHold = true;
    this.root.setAttribute("data-active", "");
    clearTimeout(this.keyT);
    this.keyT = setTimeout(() => {
      this.keyHold = false;
      if (!this.pressed) this.root.removeAttribute("data-active");
      this.#kick();
    }, 700);
  }

  #kick() {
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  }

  tick(now) {
    const dt = Math.min(1 / 30, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const up = this.pressed || this.keyHold;
    if (this.reduce.matches) {
      this.kx.x = this.dx.x = this.tx; this.kx.v = this.dx.v = 0;
      this.lift.x = 0; this.swell.x = up ? 1 : 0;
    } else {
      GooKit.spring(this.kx, this.tx, 34, 1, dt);             // silky, no overshoot
      GooKit.spring(this.dx, this.kx.x, 20, 0.55, dt);        // trails and swings
      GooKit.spring(this.lift, up ? 1 : 0, up ? 15 : 19, up ? 0.5 : 0.62, dt); // pulls out with a bob; drips back
      GooKit.spring(this.swell, up ? 1 : 0, 26, 0.7, dt);
    }
    this.#draw();
    const still = Math.abs(this.kx.x - this.tx) < 0.01 && Math.abs(this.kx.v) < 0.01 &&
      Math.abs(this.dx.x - this.kx.x) < 0.01 && Math.abs(this.dx.v) < 0.01 &&
      Math.abs(this.lift.x - (up ? 1 : 0)) < 0.001 && Math.abs(this.lift.v) < 0.001 &&
      Math.abs(this.swell.x - (up ? 1 : 0)) < 0.001 && Math.abs(this.swell.v) < 0.001;
    if (still) { this.raf = 0; return; }
    this.raf = requestAnimationFrame(this.tick);
  }

  #draw() {
    const k = this.kx.x, L = Math.max(0, this.lift.x), s = 1 + 0.14 * this.swell.x;
    this.fill.style.width = k.toFixed(2) + "px";
    this.knob.style.transform = `translateX(${k.toFixed(2)}px) scale(${s.toFixed(4)})`;
    this.handle.style.transform = `translateX(${k.toFixed(2)}px)`;
    // the drop: rises 44px; starts small inside the knob and grows to full as it leaves;
    // leans the way it swings
    const lean = Math.max(-0.5, Math.min(0.5, (this.dx.x - k) / 40));
    const rise = 44 * this.lift.x;
    const size = 0.45 + 0.55 * Math.min(1, L * 1.25);
    const tx = this.dx.x, ty = -rise;
    this.drop.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${(lean * 0.6).toFixed(3)}rad) scale(${(size * (1 + Math.abs(lean) * 0.12)).toFixed(4)}, ${(size * (1 - Math.abs(lean) * 0.08)).toFixed(4)})`;
    // the number shows once the drop is clear of the knob
    const a = Math.min(1, Math.max(0, (this.lift.x - 0.62) / 0.3));
    this.num.style.opacity = a.toFixed(3);
    this.num.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${(0.85 + 0.15 * a).toFixed(4)})`;
  }
}
