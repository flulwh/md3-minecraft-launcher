/*
 * tooltip-engine.js — the shared Tooltip (styles in tooltip.css). From tooltip.js.
 *
 *   const tips = Tooltips.attach(scopeEl);   // adds the tooltip element, wires every [data-tip] inside
 *
 * Triggers: data-tip (text), data-keys ("⌘ B", shown dimmed), data-side
 * ("top" default / "bottom", flips if there's no room), data-copy (a copy
 * button: says "Copied" in place). Triggers keep their own aria-label.
 *
 * Changes from tooltip.js, for React: triggers added later are wired too (a
 * MutationObserver); data-copy copies its own value when it has one (the
 * page's address otherwise); the toolbar's aria-pressed toggle moved to the
 * demo; destroy() lets go of everything.
 */
const CHECK = `<svg class="icon ok" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 14L8.5 17.5L19 6.5" /></svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * Tooltips: one shared tooltip element for everything marked [data-tip].
 *   data-tip    the text
 *   data-keys   an optional shortcut ("⌘ B"), shown dimmed after the text
 *   data-side   "top" (default) or "bottom"; flips if there isn't room
 *   data-copy   a copy button: clicking says "Copied" in place for a moment
 * The triggers carry their own aria-label, so the tooltip is visual only.
 */
export class Tooltips {
  /**
   * @param {HTMLElement} scope  the area: the tooltip is placed (and kept) inside it
   * @param {HTMLElement} tip    the .tip element
   * @param {{ delay?: number, skip?: number, gap?: number }} [options]
   */
  constructor(scope, tip, { delay = 500, skip = 300, gap = 8 } = {}) {
    Object.assign(this, { scope, tip, delay, skip, gap });
    this.current = null;     // trigger the tooltip belongs to
    /** @type {HTMLElement | null} */
    this.pending = null;
    this.lastHide = -Infinity;
    this.ac = new AbortController();
    this.bound = new WeakSet();
    for (const el of scope.querySelectorAll("[data-tip]")) this.#bind(/** @type {HTMLElement} */ (el));
    // triggers that arrive later
    this.mo = new MutationObserver(() => { for (const el of scope.querySelectorAll("[data-tip]")) this.#bind(/** @type {HTMLElement} */ (el)); });
    this.mo.observe(scope, { childList: true, subtree: true });
    document.addEventListener("keydown", e => { if (e.key === "Escape") this.hide(); }, { signal: this.ac.signal });
  }

  /** Warm: a tooltip is up, or was a moment ago. Neighbours then show at once. */
  get warm() { return this.tip.dataset.state === "open" || performance.now() - this.lastHide < this.skip; }

  /** @param {HTMLElement} el */
  #bind(el) {
    if (this.bound.has(el)) return;
    this.bound.add(el);
    const o = { signal: this.ac.signal };
    // (bound once: a trigger whose data-tip has since been taken off shows nothing)
    el.addEventListener("pointerenter", e => { if (e.pointerType !== "touch" && "tip" in el.dataset) this.#schedule(el); }, o);
    el.addEventListener("pointerleave", () => { if (this.current === el || this.pending === el) this.hide(); }, o);
    el.addEventListener("focus", () => { if (el.matches(":focus-visible") && "tip" in el.dataset) this.show(el); }, o);
    el.addEventListener("blur", () => { if (this.current === el) this.hide(); }, o);
    el.addEventListener("pointerdown", () => { if (!("copy" in el.dataset)) this.hide(true); }, o);
    if ("copy" in el.dataset) el.addEventListener("click", () => this.#copied(el), o);
  }

  /** @param {HTMLElement} el */
  #schedule(el) {
    clearTimeout(this.openT);
    if (this.warm) return this.show(el);
    this.pending = el;
    this.openT = setTimeout(() => this.show(el), this.delay);
  }

  /**
   * @param {HTMLElement} el
   * @param {string} [content]
   */
  show(el, content) {
    clearTimeout(this.openT);
    this.pending = null;
    const instant = this.warm;           // already up (or just was): no animation
    this.current = el;
    const keys = el.dataset.keys ? `<span class="keys">${el.dataset.keys.split(" ").map(k => `<kbd>${esc(k)}</kbd>`).join("")}</span>` : "";
    this.tip.innerHTML = content ?? `<span>${esc(el.dataset.tip)}</span>${keys}`;
    this.#place(el);
    if (instant) {
      this.tip.setAttribute("data-instant", "");
      this.tip.dataset.state = "open";
    } else {
      // start from the closed pose at the new spot, then animate open
      this.tip.setAttribute("data-instant", "");
      this.tip.dataset.state = "closed";
      void this.tip.offsetWidth;
      this.tip.removeAttribute("data-instant");
      this.tip.dataset.state = "open";
    }
  }

  hide(now = false) {
    clearTimeout(this.openT);
    clearTimeout(this.copyT);
    this.pending = null;
    if (this.tip.dataset.state !== "open") return;
    this.current = null;
    // a click hides it on the spot; otherwise a quick fade
    this.tip.toggleAttribute("data-instant", now);
    this.tip.dataset.state = "closed";
    this.lastHide = now ? -Infinity : performance.now(); // a click also ends the warm spell
  }

  /* Centred on the trigger, on its side (flipped if it won't fit), kept
     inside the frame, on whole pixels so the text stays crisp. */
  /** @param {HTMLElement} el */
  #place(el) {
    const f = this.scope.getBoundingClientRect(), r = el.getBoundingClientRect();
    const w = this.tip.offsetWidth, h = this.tip.offsetHeight, m = 8;
    let side = el.dataset.side || "top";
    const above = r.top - f.top - this.gap - h, below = r.bottom - f.top + this.gap;
    if (side === "top" && above < m) side = "bottom";
    else if (side === "bottom" && below + h > f.height - m) side = "top";
    const x = Math.min(Math.max(r.left - f.left + r.width / 2 - w / 2, m), f.width - w - m);
    const y = side === "top" ? above : below;
    this.tip.dataset.side = side;
    this.tip.style.left = Math.round(x) + "px";
    this.tip.style.top = Math.round(y) + "px";
  }

  /** @param {HTMLElement} el */
  #copied(el) {
    navigator.clipboard?.writeText(el.dataset.copy || location.href).catch(() => {});
    clearTimeout(this.openT);
    // say it in place, without re-animating
    if (this.tip.dataset.state !== "open") this.lastHide = performance.now();
    this.show(el, `${CHECK}<span>Copied</span>`);
    clearTimeout(this.copyT);
    this.copyT = setTimeout(() => {
      if (this.current === el) this.show(el);
    }, 1200);
  }

  destroy() {
    clearTimeout(this.openT);
    clearTimeout(this.copyT);
    this.mo.disconnect();
    this.ac.abort();
  }

  /**
   * Add the tooltip element to `scope` (or use the one there) and wire up its triggers.
   * @param {HTMLElement} scope
   * @param {{ delay?: number, skip?: number, gap?: number }} [options]
   */
  static attach(scope, options) {
    let tip = /** @type {HTMLElement | null} */ (scope.querySelector(":scope > .tip"));
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "fui fui-tooltip tip";
      tip.dataset.state = "closed";
      tip.setAttribute("aria-hidden", "true");
      scope.append(tip);
    }
    return new Tooltips(scope, tip, options);
  }
}
