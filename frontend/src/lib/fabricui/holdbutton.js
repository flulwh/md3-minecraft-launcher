/*
 * holdbutton.js — a "Hold to delete" button that a red cloth is drawn across.
 * Needs cloth-sheet.js. Styles in holddelete.css.
 *
 *   <button class="hb" type="button" data-label="Hold to delete" data-done="Deleted"></button>
 *   new HoldButton(el, { onConfirm: () => … });
 *
 * Hold it and a red knit cloth is pulled in from the left by its leading
 * edge, as far as you've held. Let go early and it's drawn back out the way
 * it came. Hold to the end and the label turns to the done text, the button
 * gives a little squash, and after a moment the cloth slides on out to the
 * right and the button resets. The label is drawn twice, the second copy dark
 * and cut to where the cloth lies, so the text changes colour under it.
 *
 * Keyboard: hold Space or Enter. Reduced motion (or no WebGL): a plain fill.
 */
import { ClothSheet } from "./cloth-sheet";

export class HoldButton {
  static HOLD = 1.2;        // s of holding to confirm
  static DRAIN = 0.45;      // s to draw an unfinished cloth back out
  static RESET = 1500;      // ms the done state shows
  static EXIT = 0.55;       // s for the cloth to slide out after

  /**
   * @param {HTMLElement} el the .hb button
   * @param {{ onConfirm?: () => void }} [options]
   */
  constructor(el, { onConfirm = () => {} } = {}) {
    this.el = el;
    this.onConfirm = onConfirm;
    this.label = el.dataset.label || "Hold to delete";
    this.doneText = el.dataset.done || "Deleted";
    // data-done is also the "done" state (it plays the pop): read the text, then clear it,
    // so the pop plays when a hold completes, not when the button first appears
    el.removeAttribute("data-done");
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.p = 0;
    this.holding = false;
    this.phase = "idle";            // idle | fill | done | exit
    el.setAttribute("aria-label", `${this.label}: press and hold`);
    this.canvas = document.createElement("canvas");
    this.canvas.className = "hb__cloth";
    this.bar = document.createElement("span");
    this.bar.className = "hb__bar";
    this.base = document.createElement("span");
    this.base.className = "hb__text";
    this.top = document.createElement("span");
    this.top.className = "hb__text hb__text--on";
    this.live = document.createElement("span");
    this.live.className = "hb__live";
    this.live.setAttribute("aria-live", "polite");
    el.append(this.canvas, this.bar, this.base, this.top, this.live);
    this.cloth = this.reduce ? null : new ClothSheet(this.canvas, { tint: [1.0, 0.47, 0.47], opacity: [0.97, 0.8] });
    if (this.cloth && !this.cloth.ok) this.cloth = null;
    this.#setText(this.label);
    new ResizeObserver(() => this.#size()).observe(el);
    this.#events();
  }

  #setText(t) { this.base.textContent = this.top.textContent = t; }

  #size() {
    this.w = this.el.clientWidth; this.h = this.el.clientHeight;
    if (!this.cloth) return;
    this.cloth.resize(this.w, this.h);
    this.box = { x: 0, y: 0, w: this.w, h: this.h, r: this.h * 0.4 };
    this.#fresh();
  }

  // a new cloth, waiting just off the button's left edge
  #fresh() {
    this.off = -(this.w + 8);
    this.S = this.cloth.build(this.box, this.off);
    this.cloth.clear();
    this.#cut(0, 0);
  }

  #events() {
    const el = this.el;
    const start = () => {
      if (this.phase === "done" || this.phase === "exit") return;
      this.holding = true;
      this.phase = "fill";
      el.setAttribute("data-holding", "");
      this.#kick();
    };
    const stop = () => { if (!this.holding) return; this.holding = false; el.removeAttribute("data-holding"); this.#kick(); };
    el.addEventListener("pointerdown", e => { if (e.button !== 0) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.focus({ preventScroll: true }); start(); });
    el.addEventListener("pointerup", stop);
    el.addEventListener("pointercancel", stop);
    el.addEventListener("lostpointercapture", stop);
    el.addEventListener("keydown", e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!e.repeat) start(); } });
    el.addEventListener("keyup", e => { if (e.key === " " || e.key === "Enter") stop(); });
    el.addEventListener("click", e => e.preventDefault());
  }

  #kick() {
    if (this.raf) return;
    this.last = performance.now();
    const tick = now => {
      this.raf = 0;
      const dt = Math.min(1 / 30, (now - this.last) / 1000);
      this.last = now;
      if (this.#frame(dt)) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  #frame(dt) {
    const ease = t => t * t * (3 - 2 * t);
    if (this.phase === "fill") {
      this.p = Math.min(1, Math.max(0, this.p + (this.holding ? dt / HoldButton.HOLD : -dt / HoldButton.DRAIN)));
      if (this.p >= 1) this.#confirm();
    } else if (this.phase === "exit") {
      this.ex = Math.min(1, this.ex + dt / HoldButton.EXIT);
    }
    if (!this.cloth) return this.#plain();
    const S = this.S, { nx, ny } = S, pins = [];
    if (this.phase === "exit") {
      // done: it's drawn on out to the right
      const e = this.ex * this.ex, dx = e * (this.w + 12);
      for (let j = 0; j < ny; j++) { const k = j * nx + nx - 1; pins.push([k, S.r[2 * k] + dx, S.r[2 * k + 1], 2, 0.6]); }
    } else {
      // pulled by its leading (right) edge while you hold; drawn back by its
      // trailing (left) edge when you let go: pulled, never pushed
      const off = (1 - ease(this.p)) * this.off;
      const col = this.holding || this.phase === "done" ? nx - 1 : 0;
      const lift = this.holding ? 5 * (1 - this.p) + 1 : 0;
      for (let j = 0; j < ny; j++) { const k = j * nx + col; pins.push([k, S.r[2 * k] + off, S.r[2 * k + 1], lift, 0.6]); }
    }
    this.cloth.step(dt, pins);
    this.cloth.draw({ clip: this.box });
    // the dark label follows the cloth: from its trailing edge to its leading one
    let l = 0, r = 0;
    for (let j = 0; j < ny; j++) { l += S.p[3 * (j * nx)]; r += S.p[3 * (j * nx + nx - 1)]; }
    this.#cut(l / ny, r / ny);
    if (this.phase === "exit" && this.ex >= 1) { this.phase = "idle"; this.p = 0; this.#fresh(); return false; }
    if (this.phase === "fill" && this.p <= 0 && !this.holding) {
      // settled back out of sight?
      let mv = 0;
      for (let i = 0; i < S.p.length; i++) mv = Math.max(mv, Math.abs(S.p[i] - S.q[i]));
      if (mv < 0.02) { this.phase = "idle"; this.#fresh(); return false; }
    }
    return true;
  }

  // reduced motion / no WebGL: a straight-edged fill
  #plain() {
    const p = this.phase === "exit" ? 1 : this.p;
    const l = this.phase === "exit" ? this.ex * this.w : 0;
    this.bar.style.transform = `translateX(${l}px) scaleX(${p})`;
    this.#cut(l, p * this.w);
    if (this.phase === "exit" && this.ex >= 1) { this.phase = "idle"; this.p = 0; this.bar.style.transform = "scaleX(0)"; this.#cut(0, 0); return false; }
    return this.phase === "fill" ? this.holding || this.p > 0 : this.phase !== "idle" && this.phase !== "done";
  }

  #cut(l, r) {
    const L = Math.max(0, Math.min(this.w, l)), R = Math.max(0, Math.min(this.w, r));
    this.top.style.clipPath = R - L < 0.5 ? "inset(0 100% 0 0)" : `inset(0 ${this.w - R}px 0 ${L}px)`;
  }

  #confirm() {
    this.phase = "done";
    this.holding = false;
    this.el.removeAttribute("data-holding");
    this.el.setAttribute("data-done", "");
    this.#setText(this.doneText);
    this.live.textContent = this.doneText;
    this.onConfirm();
    clearTimeout(this.resetT);
    this.resetT = setTimeout(() => {
      this.el.removeAttribute("data-done");
      this.#setText(this.label);
      this.live.textContent = "";
      this.phase = "exit";
      this.ex = 0;
      this.#kick();
    }, HoldButton.RESET);
  }

  /** stop (the component is leaving the page): no frame, timer or GL context left running */
  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearTimeout(this.resetT);
    this.cloth?.gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
