/*
 * switch-engine.js — the Switch engine (components/fabricui/switch.tsx renders the
 * markup and starts it; see switch.css for the markup).
 * Each switch fires a bubbling "change" event when it flips.
 */
/**
 * Switch: a button with role="switch". Click (or Space/Enter, which buttons
 * already turn into clicks) toggles it. Pressing stretches the knob; a
 * sideways drag moves it 1:1 and lets go wherever it is closer to.
 * Clicking the row (its label) toggles it as well.
 */
export class Switch {
  /**
   * @param {HTMLButtonElement} el
   * @param {{ onChange?: (on: boolean) => void }} [options]
   */
  constructor(el, { onChange } = {}) {
    this.el = el;
    this.knob = el.querySelector(".switch__knob");
    this.onChange = onChange;
    el.addEventListener("click", e => {
      if (this.dragged) { this.dragged = false; e.preventDefault(); return; }
      this.set(!this.checked);
    });
    el.addEventListener("pointerdown", e => this.#down(e));
    // keyboard press shows the same stretch
    el.addEventListener("keydown", e => { if (e.key === " " || e.key === "Enter") el.setAttribute("data-pressed", ""); });
    el.addEventListener("keyup", () => el.removeAttribute("data-pressed"));
    el.addEventListener("blur", () => el.removeAttribute("data-pressed"));
  }

  get checked() { return this.el.getAttribute("aria-checked") === "true"; }

  set(on) {
    if (this.el.disabled || on === this.checked) return;
    this.el.setAttribute("aria-checked", String(on));
    this.onChange?.(on);
    this.el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  #down(e) {
    if (this.el.disabled || e.button !== 0) return;
    this.#end?.();                       // a press that somehow never ended: finish it first
    const el = this.el, cs = getComputedStyle(el);
    const travel = el.clientWidth - parseFloat(cs.getPropertyValue("--knob")) - parseFloat(cs.getPropertyValue("--pad")) * 2;
    const reach = travel - parseFloat(cs.getPropertyValue("--stretch")); // the stretched knob's range
    const x0 = e.clientX, start = this.checked ? reach : 0;
    let dragging = false;
    this.dragged = false;
    el.setAttribute("data-pressed", "");
    // Hold on to the pointer from the start: wherever it's let go (over the
    // label, outside the card), the release comes back here.
    try { el.setPointerCapture(e.pointerId); } catch {}
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const dx = ev.clientX - x0;
      if (!dragging && Math.abs(dx) < 3) return;
      if (!dragging) { dragging = true; el.setAttribute("data-dragging", ""); }
      const x = Math.min(Math.max(start + dx, 0), reach);
      this.knob.style.transform = `translateX(${x}px)`;
      this.dragX = x;
    };
    const end = ev => {
      if (ev && ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
      if (this.#end !== end) return;     // already finished
      this.#end = null;
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      el.removeEventListener("lostpointercapture", end);
      window.removeEventListener("pointerup", end, true);
      el.removeAttribute("data-pressed");
      if (!dragging) return;              // a plain press: the click that follows toggles it
      // settle on whichever side it's closer to, from where it was let go
      el.removeAttribute("data-dragging");
      this.knob.style.transform = "";
      this.set(this.dragX > reach / 2);
      this.dragged = true;                // the click that follows a drag doesn't toggle again
      setTimeout(() => { this.dragged = false; }, 0);
    };
    this.#end = end;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
    window.addEventListener("pointerup", end, true); // belt and braces
  }

  #end = null;
}
