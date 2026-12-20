/*
 * popover-engine.js — Popover (popover.css). From popover.js; the share demo's
 * Copy button moved out to the demo, so the panel can hold anything.
 */
import { ClothDrop } from "./cloth-drop";

/**
 * Popover: non-modal. The trigger toggles it. Opened from the keyboard,
 * focus moves to its first control; Escape closes and returns focus to the
 * trigger; a click outside or tabbing out closes it.
 */
export class Popover {
  /**
   * @param {HTMLElement} root  the .pop element
   * @param {{ onOpenChange?: (open: boolean) => void, onHidden?: () => void }} [options]
   */
  constructor(root, { onOpenChange, onHidden } = {}) {
    this.root = root;
    this.onOpenChange = onOpenChange;
    this.trigger = /** @type {HTMLElement} */ (root.querySelector(".pop__trigger"));
    this.inner = /** @type {HTMLElement} */ (root.querySelector(".pop__inner"));
    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".pop__body"),
      inner: this.inner,
      stage: root.querySelector(".pop__cloth"),
      canvas: root.querySelector(".pop__cloth canvas"),
      onHidden: () => { onHidden?.(); this.veil.prerender(); },
    });
    this.veil.prerender();

    this.trigger.addEventListener("click", e => this.toggle(e.detail === 0));
    // a switch flipped while the cloth is still falling: the live panel takes over
    root.addEventListener("change", () => this.veil.cut());
    // the same for anything else in the panel that changes mid-fall (the demo's
    // Copy → Copied); while closed, the cloth's picture is prepared again
    this.mo = new MutationObserver(list => {
      if (list.every(m => m.target === this.inner)) return; // the collapse moving the content, or inert
      if (this.isOpen) this.veil.cut(); else this.veil.prerender();
    });
    this.mo.observe(this.inner, { subtree: true, childList: true, characterData: true, attributes: true });
    document.addEventListener("pointerdown", e => { if (this.isOpen && !root.contains(/** @type {Node} */ (e.target))) this.close(false); });
    root.addEventListener("keydown", e => {
      if (e.key === "Escape" && this.isOpen) { e.preventDefault(); this.close(true); }
    });
    // tabbing (or otherwise moving focus) anywhere outside closes it; checked
    // where focus lands, since focus can pass through the browser's own UI first
    document.addEventListener("focusin", e => { if (this.isOpen && !root.contains(/** @type {Node} */ (e.target))) this.close(false); });
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  /** @param {boolean} [fromKeyboard] */
  toggle(fromKeyboard) { if (this.isOpen) this.close(true); else this.open(fromKeyboard); }

  async open(fromKeyboard = false) {
    if (this.isOpen) return;
    this.root.setAttribute("data-open", "");
    this.trigger.setAttribute("aria-expanded", "true");
    this.inner.inert = false;
    this.onOpenChange?.(true);
    await this.veil.show(); // resolves once the panel is showing (its cloth may still be falling)
    if (fromKeyboard && this.isOpen) {
      /** @type {HTMLElement | null} */ (this.inner.querySelector("button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])"))?.focus({ preventScroll: true });
    }
  }

  /** @param {boolean} [refocus] */
  close(refocus) {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.trigger.setAttribute("aria-expanded", "false");
    this.inner.inert = true;
    this.veil.hide();
    if (refocus) this.trigger.focus({ preventScroll: true });
    this.onOpenChange?.(false);
  }

  destroy() { this.mo.disconnect(); }
}
