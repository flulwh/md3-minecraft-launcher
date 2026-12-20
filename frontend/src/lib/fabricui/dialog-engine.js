/*
 * dialog-engine.js — Dialog (dialog.css). Moved out of dialog.html so it can be used anywhere.
 */
import { ClothDrop } from "./cloth-drop";

/**
 * Dialog: modal. Opens from its trigger; focus starts on the safe action
 * and stays inside (Tab wraps); Escape or a backdrop click closes; focus
 * goes back to the trigger. The panel pops in from the centre with fabric
 * edges and fades out quietly.
 */
export class Dialog {
  /**
   * @param {HTMLElement} root  the .dlg element
   * @param {{ trigger: HTMLElement, backdrop: HTMLElement, onClose?: (reason: string) => void }} options
   */
  constructor(root, { trigger, backdrop, onClose }) {
    Object.assign(this, { root, trigger, backdrop, onClose });
    this.inner = root.querySelector(".dlg__inner");
    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".dlg__body"),
      inner: this.inner,
      stage: root.querySelector(".dlg__cloth"),
      canvas: root.querySelector(".dlg__cloth canvas"),
      tuck: 0,
    });
    this.veil.prerender();
    // centre on its resting size
    root.style.marginTop = -Math.round(root.querySelector(".dlg__body").getBoundingClientRect().height / 2) + "px";

    trigger.addEventListener("click", () => this.open());
    backdrop.addEventListener("click", () => this.close("dismiss"));
    // any [data-close] button, including ones that arrive later, closes it with its reason
    root.addEventListener("click", e => { const b = /** @type {HTMLElement} */ (e.target).closest("[data-close]"); if (b instanceof HTMLElement && root.contains(b)) this.close(b.dataset.close); });
    root.addEventListener("keydown", e => this.#onKey(e));
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  open() {
    if (this.isOpen) return;
    this.root.setAttribute("data-open", "");
    this.backdrop.dataset.state = "open";
    this.inner.inert = false;
    this.veil.pop();
    // the safe choice gets focus first
    // (or its first button, if it has no cancel)
    /** @type {HTMLElement | null} */ (this.root.querySelector('[data-close="cancel"]') || this.root.querySelector("button:not([disabled])"))?.focus({ preventScroll: true });
  }

  close(reason = "dismiss") {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.backdrop.dataset.state = "closed";
    this.inner.inert = true;
    this.veil.unpop();
    this.trigger.focus({ preventScroll: true });
    this.onClose?.(reason);
  }

  #onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); this.close("dismiss"); return; }
    if (e.key !== "Tab") return;
    // keep focus inside
    const f = [...this.root.querySelectorAll("button:not([disabled])")];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); f.at(-1).focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
}
