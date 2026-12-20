/*
 * select-engine.js — Select (select.css). Moved out of select.html so it can be used anywhere.
 * (Fabric Kit: components/fabricui/select.tsx renders the markup and starts it.)
 */
import { ClothDrop } from "./cloth-drop";

/**
 * Select: a single choice from a list. Opens on click / Enter / Space /
 * ArrowDown; arrows + Home/End move, Enter/Space picks, Escape closes,
 * typing jumps to the next option starting with that letter.
 */
export class Select {
  /**
   * @param {HTMLElement} root the .sel element
   * @param {{ options: ({ value: string, label: string, meta?: string, sep?: false } | { sep: true })[], value?: string, onChange?: (value: string) => void }} options
   */
  constructor(root, { options, value, onChange }) {
    this.root = root;
    this.options = options;
    this.onChange = onChange;
    this.value = value ?? options.find(o => !o.sep)?.value;
    this.trigger = root.querySelector(".sel__trigger");
    this.list = root.querySelector(".sel__list");
    this.inner = root.querySelector(".sel__inner");
    this.valueEl = root.querySelector("[data-value]");
    const uid = Math.random().toString(36).slice(2, 7);
    this.list.id = `sel-${uid}`;
    this.trigger.setAttribute("aria-controls", this.list.id);

    // options
    this.items = [];
    for (const o of options) {
      if (o.sep) { this.list.insertAdjacentHTML("beforeend", `<li class="sel__sep" role="separator"></li>`); continue; }
      const li = document.createElement("li");
      li.className = "sel__option";
      li.id = `${this.list.id}-${o.value}`;
      li.setAttribute("role", "option");
      li.dataset.value = o.value;
      // as text, not HTML: labels can come from data
      li.innerHTML = `<span class="sel__option-label"></span>${o.meta ? `<span class="sel__option-meta"></span>` : ""}`;
      li.firstElementChild.textContent = o.label;
      if (o.meta) li.lastElementChild.textContent = o.meta;
      this.list.append(li);
      this.items.push({ ...o, el: li });
    }

    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".sel__body"),
      inner: this.inner,
      stage: root.querySelector(".sel__cloth"),
      canvas: root.querySelector(".sel__cloth canvas"),
      // once closed, put the highlight back on the choice, ready for the next drop
      onHidden: () => { this.#activate(this.#index(this.value)); this.veil.prerender(); },
    });

    this.trigger.addEventListener("click", () => this.toggle());
    this.trigger.addEventListener("keydown", e => {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key) && !this.isOpen) { e.preventDefault(); this.open(); }
    });
    this.list.addEventListener("pointermove", e => {
      const li = e.target.closest(".sel__option");
      if (li) this.#activate(this.items.findIndex(it => it.el === li));
    });
    this.list.addEventListener("click", e => {
      const li = e.target.closest(".sel__option");
      if (li) this.pick(li.dataset.value);
    });
    this.list.addEventListener("keydown", e => this.#onKey(e));
    document.addEventListener("pointerdown", e => {
      if (this.isOpen && !root.contains(e.target)) this.close();
    });

    this.#render();
    this.#activate(this.#index(this.value));
    this.veil.prerender();
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  open() {
    this.#activate(this.#index(this.value));
    this.root.setAttribute("data-open", "");
    this.trigger.setAttribute("aria-expanded", "true");
    this.inner.inert = false;
    this.list.focus({ preventScroll: true });
    this.veil.show();
  }

  close({ focus = true } = {}) {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.trigger.setAttribute("aria-expanded", "false");
    this.inner.inert = true;
    this.veil.hide();
    if (focus) this.trigger.focus({ preventScroll: true });
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  /** (Fabric Kit) Set the value from outside (a controlled component), without calling onChange. */
  setValue(value) {
    if (value === this.value) return;
    this.value = value;
    this.#render();
    if (!this.isOpen) { this.#activate(this.#index(this.value)); this.veil.prerender(); }
  }

  /** (Fabric Kit) Stop the cloth's timers and frames when the component goes. */
  destroy() {
    const v = this.veil;
    v.token++;
    clearTimeout(v.preT); clearTimeout(v.fadeT);
    cancelAnimationFrame(v.raf); cancelAnimationFrame(v.craf); cancelAnimationFrame(v.uraf);
  }

  pick(value) {
    if (value !== this.value) {
      this.value = value;
      this.#render();
      this.onChange?.(value);
    }
    this.close();
  }

  #index(value) { return this.items.findIndex(it => it.value === value); }

  #render() {
    const cur = this.items[this.#index(this.value)];
    this.valueEl.textContent = cur ? cur.label : "";
    for (const it of this.items) it.el.setAttribute("aria-selected", String(it.value === this.value));
  }

  #activate(i) {
    if (i < 0) return;
    this.active = i;
    this.items.forEach((it, k) => it.el.toggleAttribute("data-active", k === i));
    this.list.setAttribute("aria-activedescendant", this.items[i].el.id);
  }

  #onKey(e) {
    const n = this.items.length;
    const moves = { ArrowDown: this.active + 1, ArrowUp: this.active - 1, Home: 0, End: n - 1 };
    if (e.key in moves) {
      e.preventDefault();
      this.#activate(Math.max(0, Math.min(n - 1, moves[e.key])));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      this.pick(this.items[this.active].value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.key === "Tab") {
      this.close({ focus: false });
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      // typeahead: next option starting with that letter
      const ch = e.key.toLowerCase();
      for (let k = 1; k <= n; k++) {
        const i = (this.active + k) % n;
        if (this.items[i].label.toLowerCase().startsWith(ch)) { this.#activate(i); break; }
      }
    }
  }
}
