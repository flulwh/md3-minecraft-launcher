/*
 * drawer-engine.js — a bottom sheet you drag (see drawer.css). From drawer.js.
 * Uses cloth-drop.js for the modal drawer's fabric entrance.
 * Changes for React: the "when was the pointer last pressed" listener is added
 * by each drawer (not when the file loads, so it can be imported on a server),
 * onOpen is told when it opens, and destroy() stops its motion.
 *
 *   // modal: as tall as its content, opens over a scrim, drag or flick down to close
 *   const share = new Drawer(el, { onClose });
 *   share.open(); share.close();
 *
 *   // stops: always there, rests at one of several heights (px shown; "max" = all)
 *   const places = new Drawer(el, { stops: [92, 330, "max"], start: 0, onChange: i => … });
 *   places.snapTo(1);
 *
 * Dragging follows the finger 1:1 (the handle, the header, or the content
 * when it's scrolled to the top), rubber-bands past the ends, and on release
 * settles on a spring at the stop the throw points to. Keys: the handle is a
 * button (Enter: next stop / close; ↑ ↓: stops), Escape closes a modal one.
 */
import { ClothDrop } from "./cloth-drop";

export class Drawer {
  static SPRING = { w: 22, z: 0.88 };   // settling at a stop: quick, a hint of give
  static CLOSE = { w: 20, z: 1 };       // going away: no bounce
  static lastPointer = -Infinity;

  /**
   * @param {HTMLElement} root  the .drawer
   * @param {{ stops?: (number | "max")[] | null, start?: number, onChange?: (i: number) => void, onClose?: () => void, onOpen?: () => void }} [options]
   */
  constructor(root, { stops = null, start = 0, onChange, onClose, onOpen } = {}) {
    addEventListener("pointerdown", () => { Drawer.lastPointer = performance.now(); }, true);
    this.onOpen = onOpen;
    this.root = root;
    this.modal = root.hasAttribute("data-modal");
    this.sheet = root.querySelector(".drawer__sheet");
    this.handle = root.querySelector(".drawer__handle");
    this.content = root.querySelector(".drawer__content");
    this.scrim = root.querySelector(".drawer__scrim");
    this.stage = root.querySelector(".drawer__cloth");
    this.stopsIn = stops;
    this.onChange = onChange;
    this.onClose = onClose;
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)");
    this.y = 0; this.vy = 0; this.ty = 0; this.raf = 0;
    this.tick = this.tick.bind(this);
    if (stops) root.setAttribute("data-fixed", "");

    if (this.modal && this.stage) {
      const v = new ClothDrop({ root, body: this.sheet, inner: this.content, stage: this.stage, canvas: this.stage.querySelector("canvas"), tuck: 0 });
      if (v.gl) { this.veil = v; v.prerender(); }
    }

    this.#drag();
    this.scrim?.addEventListener("click", () => this.modal ? this.close() : this.snapTo(1));
    this.handle?.addEventListener("click", () => {
      if (this.dragged) return;
      if (this.modal) return this.close();
      this.snapTo((this.at + 1) % this.stops.length);
    });
    this.handle?.addEventListener("keydown", e => {
      if (this.modal || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      this.snapTo(Math.max(0, Math.min(this.stops.length - 1, this.at + (e.key === "ArrowUp" ? 1 : -1))));
    });
    root.addEventListener("keydown", e => { if (e.key === "Escape" && this.modal && this.isOpen) { e.stopPropagation(); this.close(); } });
    // modal: Tab stays inside the drawer (wrapping), as it would in a dialog
    root.addEventListener("keydown", e => {
      if (e.key !== "Tab" || !this.modal || !this.isOpen) return;
      const f = /** @type {HTMLElement[]} */ ([...this.sheet.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]')])
        .filter(el => el.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
    });
    new ResizeObserver(() => { if (!this.raf && this.isOpen) this.#place(this.#stopY(this.at)); }).observe(root);

    if (!this.modal) {
      root.setAttribute("data-visible", "");
      root.setAttribute("data-open", "");
      this.at = start;
      this.#place(this.#stopY(start));
    } else {
      this.#place(this.#hiddenY());
    }
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; }
  get H() { return this.sheet.offsetHeight; }
  /** Stops as translateY values (0 = all the way up), lowest first. */
  get stops() {
    return this.stopsIn ? this.stopsIn.map(s => s === "max" ? 0 : Math.max(0, this.H - s)) : [0];
  }
  #stopY(i) { return this.stops[i] ?? 0; }
  #hiddenY() { return this.H + 12; }

  // ---------------------------------------------------------------- open / close

  open() {
    if (this.isOpen) return;
    this.lastFocus = document.activeElement;
    this.root.setAttribute("data-open", "");
    this.#stop();
    this.#place(0);
    this.root.style.setProperty("--scrim", "1");
    if (this.veil && !this.reduce.matches) {
      // pulled up from the bottom as a length of cloth (the live sheet waits underneath)
      // exactly where the live sheet is (fractions too), so the hand-off doesn't jump
      const r = this.sheet.getBoundingClientRect(), o = this.root.getBoundingClientRect();
      this.stage.style.left = r.left - o.left + "px";
      this.stage.style.top = r.top - o.top + "px";
      this.veil.slide(this.H + 30, "up");
    } else {
      this.root.setAttribute("data-visible", "");
    }
    this.#scrollable();
    // focus moves in; the ring shows only when it was opened from the keyboard
    const byPointer = performance.now() - Drawer.lastPointer < 800;
    // (while the cloth is still pulling it up the sheet can't take focus yet: keep trying, briefly)
    const target = this.handle || this.sheet;
    const focus = (n = 0) => {
      if (!this.isOpen) return;
      target.focus({ preventScroll: true, focusVisible: !byPointer });
      if (document.activeElement !== target && n < 40) setTimeout(() => focus(n + 1), 30);
    };
    setTimeout(focus, 30);
    this.onOpen?.();
  }

  close() {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.veil?.cut();                               // still arriving: the live sheet takes over where it is
    this.root.setAttribute("data-visible", "");
    this.#go(this.#hiddenY(), Drawer.CLOSE, () => {
      this.root.removeAttribute("data-visible");
      this.veil?.snap(false);
      this.lastFocus?.focus?.({ preventScroll: true, focusVisible: performance.now() - Drawer.lastPointer > 1500 });
      this.onClose?.();
    });
  }

  snapTo(i, v = 0) {
    i = Math.max(0, Math.min(this.stops.length - 1, i));
    const changed = i !== this.at;
    this.at = i;
    this.vy = v;
    this.#go(this.#stopY(i), Drawer.SPRING);
    this.#scrollable();
    if (changed) this.onChange?.(i);
  }

  // ---------------------------------------------------------------- motion

  #go(y, spring, done) {
    if (this.reduce.matches) { this.#place(y); this.vy = 0; done?.(); return; }
    this.ty = y; this.spring = spring; this.done = done;
    this.root.setAttribute("data-moving", "");
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  }

  #stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.done = null; this.root.removeAttribute("data-moving"); }

  tick(now) {
    const dt = Math.min(1 / 30, (now - this.last) / 1000);
    this.last = now;
    const { w, z } = this.spring, sub = 4, h = dt / sub;
    for (let i = 0; i < sub; i++) {
      this.vy += (-(w * w) * (this.y - this.ty) - 2 * z * w * this.vy) * h;
      this.y += this.vy * h;
    }
    if (Math.abs(this.y - this.ty) < 0.3 && Math.abs(this.vy) < 8) {
      this.y = this.ty; this.vy = 0;
      this.#place(this.y);
      this.raf = 0;
      this.root.removeAttribute("data-moving");
      const d = this.done; this.done = null; d?.();
      return;
    }
    this.#place(this.y);
    this.raf = requestAnimationFrame(this.tick);
  }

  /** Put the sheet at y, with everything that follows it: the scrim, the handle's stretch. */
  #place(y) {
    this.y = y;
    this.sheet.style.transform = y ? `translate3d(0, ${y.toFixed(2)}px, 0)` : "";
    const H = this.H || 1;
    let scrim;
    if (this.modal) scrim = 1 - Math.min(1, Math.max(0, y / H));
    else {
      // only darkens as it rises past the middle stop
      const mid = this.#stopY(Math.min(1, this.stops.length - 1));
      scrim = mid > 0 ? Math.max(0, Math.min(1, (mid - y) / mid)) * 0.85 : 0;
      this.scrim.style.pointerEvents = scrim > 0.15 ? "auto" : "none";
    }
    this.root.style.setProperty("--scrim", scrim.toFixed(3));
    // goo: the handle stretches along the motion and thins, then springs back
    const s = Math.min(0.75, Math.abs(this.vy) / 2600);
    this.root.style.setProperty("--hx", (1 + s).toFixed(3));
    this.root.style.setProperty("--hy", (1 / (1 + s * 0.5)).toFixed(3));
  }

  #scrollable() {
    const full = this.modal || this.at === this.stops.length - 1;
    this.root.toggleAttribute("data-scroll", full && this.content.scrollHeight > this.content.clientHeight + 1);
    if (!full) this.content.scrollTop = 0;
  }

  // ---------------------------------------------------------------- dragging

  #drag() {
    const rubber = d => 70 * (1 - Math.exp(-d / 140));
    this.sheet.addEventListener("pointerdown", e => {
      if (e.button !== 0 || !this.isOpen || this.root.hasAttribute("data-cloth")) return;
      const inContent = this.content.contains(e.target);
      const scrolled = inContent && this.root.hasAttribute("data-scroll") && this.content.scrollTop > 0;
      if (scrolled) return;                                   // the list scrolls; the drawer stays
      e.stopPropagation();                                   // not a carousel swipe
      const id = e.pointerId, y0 = e.clientY, start = this.y;
      const top = Math.min(...this.stops), bottom = this.modal ? Infinity : Math.max(...this.stops);
      let dragging = false, samples = [{ y: e.clientY, t: e.timeStamp }];
      this.dragged = false;
      const move = ev => {
        if (ev.pointerId !== id) return;
        const dy = ev.clientY - y0;
        if (!dragging) {
          if (Math.abs(dy) < 6) return;
          // at full height with a scrollable list, dragging up scrolls instead
          if (inContent && this.root.hasAttribute("data-scroll") && dy < 0) return end();
          dragging = true; this.dragged = true;
          this.#stop();
          this.root.setAttribute("data-dragging", "");
          this.root.setAttribute("data-moving", "");
          try { this.sheet.setPointerCapture(id); } catch {}
        }
        let y = start + dy;
        if (y < top) y = top - rubber(top - y);
        if (y > bottom) y = bottom + rubber(y - bottom);
        samples.push({ y: ev.clientY, t: ev.timeStamp });
        if (samples.length > 6) samples.shift();
        const a = samples[0], b = samples[samples.length - 1];
        this.vy = ((b.y - a.y) / Math.max(1, b.t - a.t)) * 1000;   // px/s, for the handle's stretch
        this.#place(y);
      };
      const end = ev => {
        removeEventListener("pointermove", move, true);
        removeEventListener("pointerup", end, true);
        removeEventListener("pointercancel", end, true);
        if (!dragging) return;
        this.root.removeAttribute("data-dragging");
        const a = samples[0], b = samples[samples.length - 1];
        const v = ev && ev.type === "pointerup" ? ((b.y - a.y) / Math.max(1, b.t - a.t)) * 1000 : 0;
        // swallow the click a drag ends with
        const eat = c => { c.stopPropagation(); c.preventDefault(); };
        this.sheet.addEventListener("click", eat, { capture: true, once: true });
        setTimeout(() => { this.sheet.removeEventListener("click", eat, { capture: true }); this.dragged = false; }, 0);
        if (this.modal) {
          // a flick down, or dragged a good way: it goes; otherwise it springs back
          if (v > 650 || this.y > this.H * 0.4) { this.vy = v; this.close(); }
          else { this.vy = v; this.#go(0, Drawer.SPRING); }
          return;
        }
        // stops: the throw decides (where it would get to), nearest stop wins
        const aim = this.y + v * 0.18;
        let best = 0;
        this.stops.forEach((s, i) => { if (Math.abs(s - aim) < Math.abs(this.stops[best] - aim)) best = i; });
        this.snapTo(best, v);
      };
      addEventListener("pointermove", move, true);
      addEventListener("pointerup", end, true);
      addEventListener("pointercancel", end, true);
    });
  }
}
