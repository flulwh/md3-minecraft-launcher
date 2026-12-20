/*
 * sheet-engine.js — Sheet (sheet.css). From sheet.js.
 */
import { ClothDrop } from "./cloth-drop";

/**
 * Sheet: modal side panel. Opens from its trigger; focus moves into the
 * sheet and stays there (Tab wraps); Escape, the backdrop, ✕ or Cancel
 * close it; focus goes back to the trigger. Pulled in as cloth, pushed out
 * plainly.
 */
export class Sheet {
  /**
   * @param {HTMLElement} root  the .sheet
   * @param {{ trigger: HTMLElement, backdrop: HTMLElement, onClose?: (reason: string) => void }} options
   */
  constructor(root, { trigger, backdrop, onClose }) {
    Object.assign(this, { root, trigger, backdrop, onClose });
    this.form = root.querySelector(".sheet__inner");
    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".sheet__body"),
      inner: this.form,
      stage: root.querySelector(".sheet__cloth"),
      canvas: root.querySelector(".sheet__cloth canvas"),
      tuck: 0,
    });
    this.veil.prerender();

    trigger.addEventListener("click", () => this.open());
    backdrop.addEventListener("click", () => this.close("dismiss"));
    // any [data-close] button, including ones that arrive later, closes it with its reason
    root.addEventListener("click", e => { const b = /** @type {HTMLElement} */ (e.target).closest("[data-close]"); if (b instanceof HTMLElement && root.contains(b)) this.close(b.dataset.close); });
    this.form.addEventListener("submit", e => { e.preventDefault(); this.close("save"); });
    root.addEventListener("keydown", e => this.#onKey(e));
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  open() {
    if (this.isOpen) return;
    this.#syncValues();
    this.root.setAttribute("data-open", "");
    this.backdrop.dataset.state = "open";
    this.form.inert = false;
    // in from just past the frame's edge: its width plus the 12px inset
    this.veil.slide(this.root.getBoundingClientRect().width + 12 + 4, "left");
    // focus the sheet itself: no field lights up mid-pull
    this.root.focus({ preventScroll: true });
  }

  close(reason = "dismiss") {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.backdrop.dataset.state = "closed";
    this.form.inert = true;
    this.veil.unslide();
    this.trigger.focus({ preventScroll: true });
    this.onClose?.(reason);
  }

  /* Typed values live in properties, not the markup the cloth texture is
     drawn from: write them back so the cloth shows what the fields hold. */
  #syncValues() {
    this.form.querySelectorAll("input").forEach(i => { if (i.type !== "password") i.setAttribute("value", i.value); });
    this.form.querySelectorAll("textarea").forEach(t => { t.textContent = t.value; });
  }

  #onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); this.close("dismiss"); return; }
    if (e.key !== "Tab") return;
    // everything that can take focus (links, selects, sliders and the like too), in order
    const f = [...this.root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]')]
      .filter(el => /** @type {HTMLElement} */ (el).offsetParent !== null);
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  }
}
