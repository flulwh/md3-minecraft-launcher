/*
 * toast-engine.js — Toast (toast.css). Moved out of toast.html so it can be used anywhere.
 * (The page's icons, escape helper, segDist and agent() live here too, as the
 * Toaster and Weave use them.)
 */
import { ClothDrop } from "./cloth-drop";
import { Dither } from "./dither";

const ICONS = {
  success: `<path d="M22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12Z" /><path d="M8 12.5L10.5 15L16 9" />`,
  error: `<circle cx="12" cy="12" r="10" /><path d="M12 8V12" /><path d="M12.125 15.75H12M12.25 15.75C12.25 15.8881 12.1381 16 12 16C11.8619 16 11.75 15.8881 11.75 15.75C11.75 15.6119 11.8619 15.5 12 15.5C12.1381 15.5 12.25 15.6119 12.25 15.75Z" />`,
  info: `<circle cx="12" cy="12" r="10" /><path d="M12 16V12" /><path d="M12.125 8.25H12M12.25 8.25C12.25 8.11193 12.1381 8 12 8C11.8619 8 11.75 8.11193 11.75 8.25C11.75 8.38807 11.8619 8.5 12 8.5C12.1381 8.5 12.25 8.38807 12.25 8.25Z" />`,
};
const CLOSE = `<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9991 19L5 5.00098" /><path d="M19 5L5.00092 18.999" /></svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l));
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
}


/**
 * Toaster: newest toast drops in on top; each dismisses itself after
 * `duration` (paused while the pointer is over the stack); at most `max`
 * show at once, the oldest leaving to make room.
 */
export class Toaster {
  /**
   * @param {HTMLElement} list  the .toasts list
   * @param {{ max?: number, duration?: number }} [options]
   */
  constructor(list, { max = 3, duration = 4000 } = {}) {
    Object.assign(this, { list, max, duration });
    this.toasts = [];
    this.paused = false;
    list.addEventListener("pointerenter", () => this.#pause(true));
    list.addEventListener("pointerleave", () => this.#pause(false));
  }

  /**
   * @param {{ title: string, description?: string, kind?: string, action?: { label: string, onClick?: () => void } | null, duration?: number, agent?: boolean }} options
   */
  show({ title, description = "", kind = "info", action = null, duration = this.duration, agent = false }) {
    const el = document.createElement("li");
    el.className = "toast";
    el.dataset.kind = kind;
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.innerHTML = `
      <div class="cloth toast__cloth" aria-hidden="true"><canvas></canvas></div>
      <div class="toast__body">
        <div class="toast__inner">
          ${agent ? `
          <div class="toast__card toast__card--agent">
            <canvas class="weave" aria-hidden="true"></canvas>
            <div class="toast__text">
              <div class="toast__title"><span class="swap">${esc(title)}</span></div>
              <div class="toast__desc"><span class="swap">${esc(description)}</span></div>
            </div>
            <div class="toast__actions"></div>
          </div>` : `
          <div class="toast__card">
            <svg class="icon toast__icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind] || ICONS.info}</svg>
            <div class="toast__text">
              <div class="toast__title">${esc(title)}</div>
              ${description ? `<div class="toast__desc">${esc(description)}</div>` : ""}
            </div>
            ${action
              ? `<button class="toast__action fui-btn fui-btn--sm fui-btn--soft" type="button">${esc(action.label)}</button>`
              : `<button class="toast__close" type="button" aria-label="Dismiss">${CLOSE}</button>`}
          </div>`}
        </div>
      </div>`;
    this.list.prepend(el);

    const t = { el, duration, left: duration, gone: false };
    t.veil = new ClothDrop({
      root: el,
      body: el.querySelector(".toast__body"),
      inner: el.querySelector(".toast__inner"),
      stage: el.querySelector(".toast__cloth"),
      canvas: el.querySelector(".toast__cloth canvas"),
      inflow: true,
      tuck: 0,
      // gone: out of the page, then its cloth lets its drawing context go
      onHidden: () => { el.remove(); this.toasts = this.toasts.filter(x => x !== t); t.veil.destroy(); },
    });
    el.querySelector(".toast__close")?.addEventListener("click", () => this.dismiss(t));
    if (action) {
      el.querySelector(".toast__action").addEventListener("click", () => { action.onClick?.(); this.dismiss(t); });
    }
    this.toasts.unshift(t);
    // too many: the oldest still showing makes way
    const live = this.toasts.filter(x => !x.gone);
    if (live.length > this.max) this.dismiss(live[live.length - 1]);

    t.veil.show();
    this.#arm(t);
    return t;
  }

  /** Re-time a toast: dismiss it `ms` from now (0: keep it until acted on). */
  expire(t, ms) {
    t.duration = t.left = ms;
    clearTimeout(t.timer);
    if (ms) this.#arm(t);
  }

  dismiss(t) {
    if (t.gone) return;
    t.weave?.stop();
    t.gone = true;
    clearTimeout(t.timer);
    t.veil.hide();
    // reduced motion or no WebGL: it hides at once, without calling onHidden, so take it out here
    if (t.veil.reduce.matches || !t.veil.gl) t.veil.onHidden?.();
  }

  /** Stop everything still running (timers, weaves): the toaster is leaving the page. */
  destroy() {
    for (const t of this.toasts) { t.gone = true; clearTimeout(t.timer); t.weave?.stop(); t.veil.destroy(); }
  }

  #arm(t) {
    clearTimeout(t.timer);
    if (this.paused || t.gone || !t.duration) return;
    t.started = performance.now();
    t.timer = setTimeout(() => this.dismiss(t), t.left);
  }

  #pause(on) {
    this.paused = on;
    for (const t of this.toasts) {
      if (t.gone) continue;
      if (on) { clearTimeout(t.timer); t.left = Math.max(800, t.left - (performance.now() - (t.started ?? performance.now()))); }
      else this.#arm(t);
    }
  }
}

/**
 * Weave: the agent toast's 1-bit dither patch. A 16×16 grid of 2px dots,
 * each lit when a value field beats its Bayer threshold (the same ordered
 * dither the cloth uses for its folds).
 *   working  the patch fills from the bottom with a soft, wavy top edge, and
 *            loose dots shimmer above it: fabric soaking up the work
 *   waiting  a slow breath from the middle
 *   done     fills, then settles into a tick knocked out of solid green
 *   failed   settles into a cross knocked out of solid red
 * It animates only while something is moving.
 */
export class Weave {
  static N = 16;
  static BAYER = Dither.T4;
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.cv = canvas;
    const dpr = Math.max(1, devicePixelRatio || 1), size = 32;
    canvas.width = canvas.height = Math.round(size * dpr);
    this.g = canvas.getContext("2d");
    this.g.scale(dpr, dpr);
    this.state = "working";
    this.p = 0; this.target = 0;      // progress, eased
    this.settle = 0;                  // 0 moving … 1 resolved into its mark
    this.t = 0;
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.frame = this.frame.bind(this);
    this.#loop();
  }
  set(state, progress) {
    if (state !== this.state) { this.state = state; this.settle = 0; }
    if (progress !== undefined) this.target = progress;
    this.#loop();
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  #loop() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }

  frame(now) {
    const dt = Math.min(1 / 30, (now - this.last) / 1000); this.last = now;
    this.t += dt;
    const resolved = this.state === "done" || this.state === "failed";
    const goal = resolved ? 1 : this.target;
    this.p += (goal - this.p) * (1 - Math.exp(-dt * 5));                 // ease toward the goal
    if (resolved && this.p > 0.97) this.settle = Math.min(1, this.settle + dt / 0.35);
    if (this.reduce.matches) { this.p = goal; if (resolved) this.settle = 1; }
    this.#draw();
    const still = resolved && this.settle >= 1;
    if (still) { this.raf = 0; return; }
    this.raf = requestAnimationFrame(this.frame);
  }

  #draw() {
    const { N, BAYER } = Weave, g = this.g, cell = 32 / N, t = this.t, st = this.state;
    const css = getComputedStyle(this.cv);   // (where the toast is: a wrapper can set its own theme)
    const on = st === "done" ? css.getPropertyValue("--fabric-success") : st === "failed" ? css.getPropertyValue("--fabric-danger") : css.getPropertyValue("--fabric-text");
    g.clearRect(0, 0, 32, 32);
    const ease = this.settle * this.settle * (3 - 2 * this.settle);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v;
      if (st === "waiting") {
        const d = Math.hypot(x - 7.5, y - 7.5) / 8;
        v = 0.62 - d * 0.55 + 0.16 * Math.sin(t * 2.4 - d * 3);
      } else {
        // the fill line: wavy, rising with progress
        const level = N * (1 - this.p) + Math.sin(x * 0.7 + t * 3.2) * 0.9 + Math.sin(x * 0.31 - t * 1.7) * 0.6;
        const below = 1 / (1 + Math.exp(-(y - level) * 1.6));
        const shimmer = 0.5 + 0.5 * Math.sin(x * 2.1 + y * 1.3 + t * 5.3) * Math.sin(x * 0.9 - y * 1.7 - t * 3.1);
        v = below * 0.92 + (1 - below) * shimmer * 0.32;
        if (st === "done" || st === "failed") v = v + (1 - v) * ease;  // resolve to solid
      }
      let lit = v > BAYER[(y % 4) * 4 + (x % 4)];
      if ((st === "done" || st === "failed") && ease > 0) {
        // knock the mark out of the solid: a tick or a cross
        const cx = x + 0.5, cy = y + 0.5;
        const mark = st === "done"
          ? Math.min(segDist(cx, cy, 4, 8.6, 7, 11.6), segDist(cx, cy, 7, 11.6, 12.2, 5))
          : Math.min(segDist(cx, cy, 5, 5, 11, 11), segDist(cx, cy, 11, 5, 5, 11));
        if (mark < 1.05 * ease) lit = false;
      }
      if (!lit) continue;
      g.fillStyle = on;
      g.globalAlpha = st === "working" || st === "waiting" ? 0.85 : 1;
      g.fillRect(x * cell + 0.2, y * cell + 0.2, cell - 0.4, cell - 0.4);
    }
    g.globalAlpha = 1;
  }
}

/**
 * agent(): a toast that follows one task. Returns a handle to move it on:
 *   step({ title, description, state, progress, actions, expire })
 * Text changes slide in place; actions are buttons on the right (the
 * library's small buttons). Working and waiting toasts stay; done ones go
 * after `expire`; failed ones stay until you act.
 * @param {Toaster} toaster
 * @param {{ title: string, description?: string, state?: string, progress?: number }} options
 */
export function agent(toaster, { title, description, state = "working", progress = 0.08 }) {
  const t = toaster.show({ agent: true, title, description, duration: 0 });
  const el = t.el, actions = el.querySelector(".toast__actions");
  t.weave = new Weave(el.querySelector(".weave"));
  const swap = (span, text) => {
    if (span.textContent === text) return;
    span.setAttribute("data-out", "");
    setTimeout(() => { span.textContent = text; span.removeAttribute("data-out"); }, 150);
  };
  const handle = {
    step({ title, description, state = "working", progress, actions: acts = [], expire = 0 }) {
      if (t.gone) return handle;
      if (title) swap(el.querySelector(".toast__title .swap"), title);
      if (description !== undefined) swap(el.querySelector(".toast__desc .swap"), description);
      el.dataset.state = state;
      el.setAttribute("role", state === "failed" ? "alert" : "status");
      t.weave.set(state, progress);
      actions.innerHTML = "";
      for (const a of acts) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `fui-btn fui-btn--sm fui-btn--${a.look || "soft"}`;
        b.textContent = a.label;
        // (an action with nothing of its own to do just dismisses the toast)
        b.addEventListener("click", () => { if (a.onClick) a.onClick(handle); else handle.dismiss(); });
        actions.append(b);
      }
      toaster.expire(t, expire);
      return handle;
    },
    dismiss() { toaster.dismiss(t); },
    get gone() { return t.gone; },
  };
  handle.step({ state, progress });
  return handle;
}
