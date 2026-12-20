import { ClothDrop } from "./cloth-drop";

/*
 * accordion-engine.js — Accordion (accordion.css). Moved out of accordion.html so it can be used anywhere.
 */

const CHEVRON = `<svg class="icon acc__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" /></svg>`;

/**
 * Accordion: one item open at a time (opening one collapses the other),
 * clicking the open one closes it. Arrow keys move between questions.
 */
export class Accordion {
  /**
   * @param {HTMLElement} root
   * @param {({ q: string, a: string[] } | HTMLElement)[]} items  questions to build, or `.acc__item`s already in root (rendered by accordion.tsx)
   * @param {{ open?: number, onChange?: (index: number) => void }} [options]  onChange: the open item's index (-1: none) after a click
   */
  constructor(root, items, { open = 0, onChange } = {}) {
    this.root = root;
    this.onChange = onChange;
    this.items = items.map((item, i) => this.#build(item, i));
    this.openIndex = -1;
    // items already showing that shouldn't be (accordion.tsx re-creates this
    // over a live list when items come or go): shut, instantly
    this.items.forEach((it, j) => {
      if (j === open || !["data-open", "data-visible", "data-cloth"].some(a => it.el.hasAttribute(a))) return;
      it.el.removeAttribute("data-open");
      it.trigger.setAttribute("aria-expanded", "false");
      it.inner.inert = true;
      it.veil.snap(false);
    });
    if (open >= 0) this.#setOpen(open, false);
    root.addEventListener("keydown", e => this.#onKey(e));
  }

  #build(item, i) {
    // already rendered (accordion.tsx): wired up as it is; otherwise built here
    const el = item instanceof HTMLElement ? item : document.createElement("div");
    if (!(item instanceof HTMLElement)) {
    const { q, a } = item;
    el.className = "acc__item";
    el.innerHTML = `
      <button class="acc__trigger" id="acc-q${i}" type="button" aria-expanded="false" aria-controls="acc-a${i}">
        <span>${q}</span>${CHEVRON}
      </button>
      <div class="cloth acc__cloth" aria-hidden="true"><canvas></canvas></div>
      <div class="acc__body" id="acc-a${i}" role="region" aria-labelledby="acc-q${i}">
        <div class="acc__inner" inert>${a.map(p => `<p>${p}</p>`).join("")}</div>
      </div>`;
    this.root.append(el);
    }
    const trigger = el.querySelector(".acc__trigger");
    const inner = el.querySelector(".acc__inner");
    const body = el.querySelector(".acc__body");
    // the cloth (and its drawing context) only once the item first opens: a page
    // keeps few drawing contexts, and a long FAQ would otherwise take one per question
    if (!el.hasAttribute("data-visible")) body.style.height = ClothDrop.TOP + "px";
    const make = () => new ClothDrop({ root: el, body, inner, stage: el.querySelector(".acc__cloth"), canvas: el.querySelector(".acc__cloth canvas"), inflow: true });
    // its texture drawn as the pointer or focus arrives, ready before the click: never
    // at page load (an item open from the start gets its cloth then), when the page
    // around it may not have settled and the picture would keep that early look
    const warm = () => it.veil.prerender();
    trigger.addEventListener("pointerenter", warm, { once: true });
    trigger.addEventListener("focus", warm, { once: true });
    trigger.addEventListener("click", () => this.toggle(i));
    const it = { el, trigger, inner, cloth: null, get veil() { return (this.cloth ??= make()); } };
    return it;
  }

  toggle(i) {
    if (this.openIndex === i) this.#close(i);
    else this.#setOpen(i, true);
    this.onChange?.(this.openIndex);
  }

  #setOpen(i, animate) {
    const it = this.items[i];
    if (!it) return;   // no such item (none yet, or an index past the end)
    if (this.openIndex >= 0 && this.openIndex !== i) this.#close(this.openIndex);
    this.openIndex = i;
    it.el.setAttribute("data-open", "");
    it.trigger.setAttribute("aria-expanded", "true");
    it.inner.inert = false;
    if (animate) it.veil.show();
    else it.veil.snap(true);
  }

  #close(i) {
    const it = this.items[i];
    if (!it) return;
    if (this.openIndex === i) this.openIndex = -1;
    it.el.removeAttribute("data-open");
    it.trigger.setAttribute("aria-expanded", "false");
    it.inner.inert = true;
    it.veil.hide();
  }

  #onKey(e) {
    const triggers = this.items.map(it => it.trigger);
    const at = triggers.indexOf(document.activeElement);
    if (at < 0) return;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: triggers.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    triggers[(to + triggers.length) % triggers.length].focus();
  }

  /** Taken down (mount() removes its listeners): stop the cloths' timers. */
  destroy() {
    for (const { cloth: v } of this.items) {
      if (!v) continue;
      clearTimeout(v.preT);
      cancelAnimationFrame(v.raf);
      cancelAnimationFrame(v.craf);
      cancelAnimationFrame(v.uraf);
      v.token++;
    }
  }
}
