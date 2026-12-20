/*
 * goo-liquid-engine.js — from goo-sliders.js (styles in components/fabricui/goo-liquid.css).
 *
 *   new GooLiquid(el, { value, onChange })
 *     A thick bar filled with liquid (a volume control). The liquid's front
 *     reaches for your finger ahead of the rest of it, stretching on a neck,
 *     then the body catches up and the surface settles flat.
 * Its liquid parts sit in one layer under the #fabric-goo filter (blur, then a hard
 * alpha cut), so shapes that touch flow into each other. Everything moves on
 * springs, every frame. Keyboard: arrows (Shift ×10), Page Up/Down, Home/End.
 */
import { GooKit } from "./goo";

export class GooLiquid {
  /**
   * @param {HTMLElement} root the .gl element
   * @param {{ value?: number, onChange?: (value: number) => void }} [options]
   */
  constructor(root, { value = 50, onChange } = {}) {
    Object.assign(this, { root, onChange });
    this.body = root.querySelector(".gl__body");
    this.head = root.querySelector(".gl__head");
    this.num = root.querySelector(".gl__num");
    this.handle = root;
    this.value = value;
    this.W = root.clientWidth;
    this.b = { x: this.#xOf(value), v: 0 };     // the body of the liquid
    this.h = { x: this.#xOf(value), v: 0 };     // its front, reaching ahead
    this.t = this.b.x;
    this.pressed = false;
    GooKit.loop(this, dt => this.#frame(dt));
    root.addEventListener("pointerdown", e => this.#down(e));
    root.addEventListener("keydown", e => {
      const v = GooKit.key(e, this.value, 0, 100, 1);
      if (v === undefined) return;
      e.preventDefault();
      this.#set(v);
      this.t = this.#xOf(this.value);
      this.kick();
    });
    new ResizeObserver(() => { this.W = root.clientWidth; this.t = this.#xOf(this.value); this.kick(); }).observe(root);
    this.#set(value, true);
    this.#draw();
  }

  #xOf(v) { return (v / 100) * this.W; }

  #set(v, force) {
    v = Math.round(Math.min(100, Math.max(0, v)));
    if (v === this.value && !force) return;
    this.value = v;
    this.num.textContent = v;
    this.root.setAttribute("aria-valuenow", v);
    this.root.toggleAttribute("data-muted", v === 0);
    if (!force) this.onChange?.(v);
  }

  #down(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.root.focus({ preventScroll: true });
    this.root.setPointerCapture(e.pointerId);
    const r = this.root.getBoundingClientRect();
    const to = ev => {
      const x = Math.min(this.W, Math.max(0, ev.clientX - r.left));
      this.t = x;
      this.#set((x / this.W) * 100);
      this.kick();
    };
    this.pressed = true;
    this.root.setAttribute("data-active", "");
    to(e);
    const move = ev => to(ev);
    const up = () => {
      this.pressed = false;
      this.root.removeAttribute("data-active");
      this.t = this.#xOf(this.value);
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
    if (GooKit.reduced()) { this.b.x = this.h.x = this.t; this.b.v = this.h.v = 0; }
    else {
      GooKit.spring(this.h, this.t, 34, 0.9, dt);       // the front: quick, right after the finger
      GooKit.spring(this.b, this.t, 13, 0.62, dt);      // the body: heavier, sloshes in behind
    }
    this.#draw();
    return !(GooKit.still(this.b, this.t) && GooKit.still(this.h, this.t));
  }

  #draw() {
    const b = this.b.x, h = this.h.x, D = this.head.offsetWidth;
    this.body.style.transform = `scaleX(${Math.max(0, b + 24).toFixed(2)})`;
    // the front: a round drop whose far side sits on the surface (so at rest
    // it's lost inside the liquid); when the finger runs ahead it runs ahead
    // too, joined to the body by a neck of goo
    const lead = h - D;
    this.head.style.transform = `translateX(${lead.toFixed(2)}px) scale(${(1 - Math.min(0.25, Math.abs(h - b) / 400)).toFixed(4)})`;
    this.head.style.opacity = h < 2 && b < 2 ? 0 : 1;
  }

  /** a new value from outside (a controlled component): glides there, no onChange */
  set(v) {
    this.#set(v, true);
    this.t = this.#xOf(this.value);
    this.kick();
  }

  /** stop (the component is leaving the page) */
  destroy() { this.stop(); }
}
