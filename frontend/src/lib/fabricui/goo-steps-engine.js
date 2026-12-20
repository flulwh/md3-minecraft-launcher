/*
 * goo-steps-engine.js — from goo-sliders.js (styles in components/fabricui/goo-steps.css).
 *
 *   new GooSteps(el, { steps: ["240p", …], value, onChange })
 *     A bead on a string of step dots: it slides freely while you drag,
 *     swallowing each dot it passes, and drops into the nearest step with a
 *     little wobble when you let go.
 * Its liquid parts sit in one layer under the #fabric-goo filter (blur, then a hard
 * alpha cut), so shapes that touch flow into each other. Everything moves on
 * springs, every frame. Keyboard: arrows (Shift ×10), Page Up/Down, Home/End.
 */
import { GooKit } from "./goo";

export class GooSteps {
  /**
   * @param {HTMLElement} root the .gst element
   * @param {{ steps: string[], value?: number, onChange?: (index: number, step: string) => void }} options
   */
  constructor(root, { steps, value = 0, onChange } = {}) {
    Object.assign(this, { root, steps, onChange });
    this.track = root.querySelector(".gst__track");
    this.fill = root.querySelector(".gst__fill");
    this.knob = root.querySelector(".gst__knob");
    this.dots = [...root.querySelectorAll(".gst__dot")];
    this.labels = [...root.querySelectorAll(".gst__label")];
    this.handle = root.querySelector(".gst__handle");
    this.n = steps.length;
    this.value = value;
    this.W = this.track.clientWidth;
    this.k = { x: this.#xOf(value), v: 0 };
    this.sw = { x: 0, v: 0 };
    this.t = this.k.x;
    this.pressed = false;
    GooKit.loop(this, dt => this.#frame(dt));
    root.addEventListener("pointerdown", e => this.#down(e));
    this.handle.addEventListener("keydown", e => {
      const v = GooKit.key(e, this.value, 0, this.n - 1, 1);
      if (v === undefined) return;
      e.preventDefault();
      this.#set(Math.round(Math.min(this.n - 1, Math.max(0, v))));
      this.t = this.#xOf(this.value);
      this.kick();
    });
    this.labels.forEach((l, i) => l.addEventListener("click", () => { this.#set(i); this.t = this.#xOf(i); this.kick(); }));
    new ResizeObserver(() => { this.W = this.track.clientWidth; this.#place(); this.t = this.#xOf(this.value); this.kick(); }).observe(this.track);
    this.#place();
    this.#set(value, true);
    this.#draw();
  }

  // steps sit inset by a dot's radius, so the end dots line up with the track's ends
  static INSET = 5;
  #xOf(i) { const r = GooSteps.INSET; return r + (i / (this.n - 1)) * (this.W - 2 * r); }

  #place() {
    this.dots.forEach((d, i) => { d.style.transform = `translateX(${this.#xOf(i).toFixed(2)}px)`; });
    // labels: the end ones flush with the track's ends, the rest centred on their dot
    this.labels.forEach((l, i) => {
      l.style.left = `${this.#xOf(i).toFixed(2)}px`;
      l.style.translate = i === 0 ? `-${GooSteps.INSET}px 0` : i === this.n - 1 ? `calc(-100% + ${GooSteps.INSET}px) 0` : "-50% 0";
    });
  }

  #set(i, force) {
    if (i === this.value && !force) return;
    this.value = i;
    this.handle.setAttribute("aria-valuenow", i);
    this.handle.setAttribute("aria-valuetext", this.steps[i]);
    this.labels.forEach((l, k) => l.toggleAttribute("data-on", k === i));
    if (!force) this.onChange?.(i, this.steps[i]);
  }

  #down(e) {
    if (e.button !== 0 || e.target.closest(".gst__label")) return;
    e.preventDefault();
    this.handle.focus({ preventScroll: true });
    this.root.setPointerCapture(e.pointerId);
    const r = this.track.getBoundingClientRect();
    const to = ev => {
      // while you drag it slides freely (swallowing dots); the step it's nearest is the value
      const lo = this.#xOf(0), hi = this.#xOf(this.n - 1);
      const x = Math.min(hi, Math.max(lo, ev.clientX - r.left));
      this.t = x;
      this.#set(Math.round(((x - lo) / (hi - lo)) * (this.n - 1)));
      this.kick();
    };
    this.pressed = true;
    this.root.setAttribute("data-active", "");
    to(e);
    const move = ev => to(ev);
    const up = () => {
      this.pressed = false;
      this.root.removeAttribute("data-active");
      this.t = this.#xOf(this.value);       // drops into the step
      this.kick();
      this.root.removeEventListener("pointermove", move);
      this.root.removeEventListener("pointerup", up);
      this.root.removeEventListener("pointercancel", up);
    };
    this.root.addEventListener("pointermove", move);
    this.root.addEventListener("pointerup", up);
    this.root.addEventListener("pointercancel", up);
  }

  #frame(dt) {
    const sw = this.pressed ? 1 : 0;
    if (GooKit.reduced()) { this.k.x = this.t; this.k.v = 0; this.sw.x = sw; }
    else {
      // dragging: close behind the finger; let go: snaps in with a wobble
      if (this.pressed) GooKit.spring(this.k, this.t, 30, 1, dt);
      else GooKit.spring(this.k, this.t, 22, 0.42, dt);
      GooKit.spring(this.sw, sw, 24, 0.6, dt);
    }
    this.#draw();
    return !(GooKit.still(this.k, this.t) && GooKit.still(this.sw, sw));
  }

  #draw() {
    const x = this.k.x;
    const r0 = GooSteps.INSET;
    this.fill.style.transform = `translateX(${r0}px) scaleX(${Math.max(0, x - r0).toFixed(2)})`;
    // stretched a touch along its speed, like a drop on the move
    const st = Math.min(0.35, Math.abs(this.k.v) / 2400);
    this.knob.style.transform = `translateX(${x.toFixed(2)}px) scale(${(1 + 0.12 * this.sw.x + st).toFixed(4)}, ${(1 + 0.12 * this.sw.x - st * 0.5).toFixed(4)})`;
    this.handle.style.transform = `translateX(${x.toFixed(2)}px)`;
    // dots behind the bead are part of the filled string
    this.dots.forEach((d, i) => d.toggleAttribute("data-on", this.#xOf(i) <= x + 0.5));
  }

  /** a new step from outside (a controlled component): glides there, no onChange */
  set(i) {
    this.#set(Math.round(Math.min(this.n - 1, Math.max(0, i))), true);
    this.t = this.#xOf(this.value);
    this.kick();
  }

  /** stop (the component is leaving the page) */
  destroy() { this.stop(); }
}
