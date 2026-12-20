/*
 * tabs-engine.js — Tabs (tabs.css). From tabs.js.
 * Changes for React: panels are found inside the root (not by document id),
 * onChange reports the new tab, a `start` tab can be given, and a value set
 * from code goes through select().
 */
import { ClothDrop } from "./cloth-drop";
import { GooSlide } from "./goo-slide";

/**
 * Tabs: automatic activation (arrow keys move and select, wrapping; Home and
 * End jump). The highlight slides under the chosen tab; the new panel's
 * content ripples in from that side. Typed values are written back into the
 * markup when you leave a tab, so its cloth shows what the fields hold.
 */
export class Tabs {
  /**
   * @param {HTMLElement} root  the .tabs
   * @param {{ start?: number, onChange?: (i: number) => void }} [options]
   */
  constructor(root, { start = 0, onChange } = {}) {
    this.onChange = onChange;
    this.list = root.querySelector(".tabs__list");
    this.indicator = root.querySelector(".tabs__indicator");
    this.slide = new GooSlide(this.indicator, { axis: "x", keepCross: true });
    this.tabs = [...root.querySelectorAll(".tab")];
    this.panels = this.tabs.map(t => {
      const el = /** @type {any} */ (root.querySelector(`#${CSS.escape(t.getAttribute("aria-controls") || "")}`));
      el.veil = new ClothDrop({
        root: el,
        body: el.querySelector(".tabpanel__body"),
        inner: el.querySelector(".tabpanel__inner"),
        stage: el.querySelector(".tabpanel__cloth"),
        canvas: el.querySelector(".tabpanel__cloth canvas"),
        tuck: 0,
      });
      el.veil.snap(false);
      el.veil.prerender();
      return el;
    });
    this.i = start;
    // (set up again over live tabs, as tabs.tsx does when they change: say which is open)
    this.tabs.forEach((t, k) => {
      t.setAttribute("aria-selected", String(k === start));
      t.tabIndex = k === start ? 0 : -1;
    });
    this.panels[start]?.veil.snap(true);
    this.#moveIndicator(true);

    this.tabs.forEach((t, i) => t.addEventListener("click", () => this.select(i, true)));
    this.list.addEventListener("keydown", e => {
      const n = this.tabs.length;
      const to = { ArrowRight: this.i + 1, ArrowLeft: this.i - 1, Home: 0, End: n - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      this.select((to + n) % n, true);
      this.tabs[this.i].focus();
    });
    // a switch flipped while the panel is still waving in: the live panel takes over
    root.addEventListener("change", () => this.panels[this.i].veil.cut());
    // fonts can shift the tab widths after load
    document.fonts.ready.then(() => this.#moveIndicator(true));
  }

  /**
   * @param {number} i
   * @param {boolean} [user]  from a click or a key (onChange is told)
   */
  select(i, user = false) {
    if (i === this.i) return;
    const dir = i > this.i ? 1 : -1;
    const from = this.panels[this.i], to = this.panels[i];
    this.#keepValues(from);
    from.veil.snap(false);
    from.veil.prerender();
    this.i = i;
    this.tabs.forEach((t, k) => {
      t.setAttribute("aria-selected", String(k === i));
      t.tabIndex = k === i ? 0 : -1;
    });
    this.#moveIndicator(false);
    to.veil.swapIn(dir);
    if (user) this.onChange?.(i);
  }

  #keepValues(panel) {
    panel.querySelectorAll("input").forEach(inp => {
      if (inp.type !== "password") inp.setAttribute("value", inp.value);
    });
  }

  #moveIndicator(instant) {
    if (this.tabs[this.i]) this.slide.to(this.tabs[this.i], instant);
  }

}
