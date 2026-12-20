/*
 * combobox-engine.js — a field you type into to find an option (see combobox.css).
 * From combobox.js. Uses cloth-drop.js; badge.css for chips; checkbox.css for multiple.
 * Added for React: setValue() (a value set from code), setOptions() and destroy().
 *
 *   const cb = new Combobox(el, {
 *     options: [{ value, label, meta?, lead?: "<html>", group?, dot?: "#hex" }],
 *     value: "ada",                 // or ["bug", "docs"] with multiple
 *     multiple: false,
 *     placeholder: "Search people",
 *     label: "Assignee",            // for screen readers
 *     create: { label: q => `Invite “${q}”`, make: q => ({ value, label }) },   // optional
 *     empty: q => "No one matches",
 *     onChange: value => …,
 *     onRender: listEl => …,        // after the list is drawn (avatars)
 *   });
 *
 * Opens on click, typing or ↓. ↑ ↓ move, Enter picks (multiple: toggles and
 * stays open), Escape closes (and puts the field back), Tab leaves.
 * Multiple: Backspace in an empty field removes the last chip.
 */
import { ClothDrop } from "./cloth-drop";

// text that goes into HTML (labels can come from users: "Create …")
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export class Combobox {
  static CHEVRON = `<path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" />`;
  static X = `<path d="M18.9991 19L5 5.00098" /><path d="M19 5L5.00092 18.999" />`;
  static PLUS = `<path d="M12 4V20M20 12H4" />`;
  static #uid = 0;

  /**
   * @param {HTMLElement} root
   * @param {any} o  the options above
   */
  constructor(root, o) {
    this.root = root;
    this.o = Object.assign({ multiple: false, placeholder: "Search", label: "Options", empty: () => "Nothing found" }, o);
    this.options = this.o.options.slice();
    this.multi = this.o.multiple;
    this.value = this.multi ? new Set(this.o.value || []) : (this.o.value ?? null);
    this.query = "";
    this.active = -1;
    const id = `cb-${++Combobox.#uid}`;
    const svg = (d, cls = "icon") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    root.classList.add("cb");
    root.innerHTML = `
      <div class="cb__panel">
        <div class="cb__field">
          ${this.multi ? "" : `<span class="cb__lead" aria-hidden="true"></span>`}
          <input class="cb__input" type="text" role="combobox" autocomplete="off" spellcheck="false"
            aria-label="${esc(this.o.label)}" aria-expanded="false" aria-controls="${id}" aria-autocomplete="list" placeholder="${esc(this.o.placeholder)}" />
          <button class="cb__toggle" type="button" tabindex="-1" aria-label="Show options">${svg(Combobox.CHEVRON)}</button>
        </div>
        <div class="cloth cb__cloth" aria-hidden="true"><canvas></canvas></div>
        <div class="cb__body"><div class="cb__inner" inert><ul class="cb__list" id="${id}" role="listbox" aria-label="${esc(this.o.label)}"${this.multi ? ` aria-multiselectable="true"` : ""}></ul></div></div>
      </div>`;
    this.field = root.querySelector(".cb__field");
    this.input = root.querySelector(".cb__input");
    this.list = root.querySelector(".cb__list");
    this.inner = root.querySelector(".cb__inner");
    this.lead = root.querySelector(".cb__lead");
    this.stage = root.querySelector(".cb__cloth");
    this.svg = svg;

    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".cb__body"),
      inner: this.inner,
      stage: this.stage,
      canvas: this.stage.querySelector("canvas"),
      // closed: back to the full list, ready (and pictured) for the next drop
      onHidden: () => { this.#reset(); this.veil.prerender(); },
    });

    // opening
    this.field.addEventListener("pointerdown", e => {
      if (e.target.closest(".badge__remove")) return;
      if (e.target !== this.input) e.preventDefault();          // keep the caret in the field
      this.input.focus();
      if (e.target.closest(".cb__toggle")) { if (this.isOpen) this.close(); else this.open(); }
      else this.open();
    });
    // single: focusing selects the choice's text, so typing replaces it (the
    // mouse-up that ends the focusing click would otherwise drop the selection)
    let keep = false;
    this.input.addEventListener("focus", () => { if (!this.multi && this.input.value) { this.input.select(); keep = true; } });
    this.input.addEventListener("mouseup", e => { if (keep) { e.preventDefault(); keep = false; } });
    this.input.addEventListener("input", () => this.#typed());
    this.input.addEventListener("keydown", e => this.#key(e));
    // the list: hover lights, a click picks (without taking focus from the field)
    this.list.addEventListener("pointerdown", e => e.preventDefault());
    this.list.addEventListener("pointermove", e => {
      const li = e.target.closest(".cb__option");
      if (li) this.#activate(this.items.indexOf(li));
    });
    this.list.addEventListener("click", e => {
      const li = e.target.closest(".cb__option");
      if (li) this.#choose(this.items.indexOf(li));
    });
    // chips
    this.field.addEventListener("click", e => {
      const x = e.target.closest(".badge__remove");
      if (x) this.#toggle(x.closest(".cb__chip").dataset.value, { from: "chip" });
    });
    document.addEventListener("pointerdown", e => { if (this.isOpen && !root.contains(e.target)) this.close({ restore: true }); });
    this.input.addEventListener("blur", () => setTimeout(() => {
      if (this.isOpen && !root.contains(document.activeElement)) this.close({ restore: true });
    }, 0));

    this.#chips();
    this.#showValue();
    this.#reset();
    this.veil.prerender();
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  /**
   * A value set from code (a string, or an array with multiple): the field,
   * the chips and the list follow, without calling onChange.
   * @param {any} v
   */
  setValue(v) {
    if (this.multi) {
      const next = new Set(v || []);
      const gone = [...this.value].filter(x => !next.has(x));
      this.value = next;
      gone.forEach(x => this.#chips(null, x));
      this.#chips();
    } else {
      this.value = v ?? null;
    }
    if (this.isOpen) { if (this.root.hasAttribute("data-cloth")) this.veil.cut(); this.#render(); }
    else { this.#reset(); this.veil.prerender(); }
  }

  /**
   * New options from code (loaded later, say): the list, the field and the
   * chips follow. Created options are kept.
   * @param {any[]} options
   */
  setOptions(options) {
    const made = this.options.filter(o => !this.o.options.includes(o) && !options.some(x => x.value === o.value));
    this.o.options = options;
    this.options = [...options, ...made];
    if (this.multi) { this.field.querySelectorAll(".cb__chip").forEach(c => c.remove()); this.#chips(); }
    if (this.isOpen) { if (this.root.hasAttribute("data-cloth")) this.veil.cut(); this.#render(); }
    else { this.#reset(); this.veil.prerender(); }
  }

  destroy() { clearTimeout(this.veil.preT); }

  open() {
    if (this.isOpen) return;
    this.#fit();
    this.root.setAttribute("data-open", "");
    this.input.setAttribute("aria-expanded", "true");
    this.inner.inert = false;
    this.veil.show();
  }

  close({ restore = false } = {}) {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.input.setAttribute("aria-expanded", "false");
    this.input.removeAttribute("aria-activedescendant");
    this.inner.inert = true;
    if (restore || !this.multi) this.#showValue();
    this.veil.hide();
  }

  // ---------------------------------------------------------------- typing

  #typed() {
    this.query = this.input.value.trim();
    if (!this.multi && this.lead) this.lead.innerHTML = "";     // typing: the old choice's avatar goes
    // the list is about to change: the cloth (a picture of the old one) steps aside
    if (this.root.hasAttribute("data-cloth")) this.veil.cut();
    this.#render();
    this.#activate(this.items.length ? 0 : -1);
    this.open();
  }

  #key(e) {
    const n = this.items.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!this.isOpen) return this.open();
      if (!n) return;
      const d = e.key === "ArrowDown" ? 1 : -1;
      this.#activate(this.active < 0 ? (d > 0 ? 0 : n - 1) : (this.active + d + n) % n);
    } else if (e.key === "Enter") {
      if (!this.isOpen || this.active < 0) return;
      e.preventDefault();
      this.#choose(this.active);
    } else if (e.key === "Escape") {
      if (!this.isOpen) { if (!this.multi && this.input.value) { this.input.value = ""; } return; }
      e.preventDefault();
      this.close({ restore: true });
    } else if (e.key === "Tab") {
      this.close({ restore: true });
    } else if (e.key === "Backspace" && this.multi && !this.input.value && this.value.size) {
      const last = [...this.value].pop();
      this.#toggle(last, { from: "chip" });
    }
  }

  // ---------------------------------------------------------------- choosing

  #choose(i) {
    const li = this.items[i];
    if (!li) return;
    if (li.dataset.create !== undefined) {
      const made = this.o.create.make(this.query);
      this.options.push(made);
      return this.#choose(this.#pick(made.value));
    }
    const value = li.dataset.value;
    if (this.multi) {
      this.#toggle(value, { from: "list" });
    } else {
      this.value = value;
      this.query = "";
      this.close();
      this.o.onChange?.(value);
    }
  }

  /** Index of an option after a redraw (for "create", then pick it). */
  #pick(value) {
    this.query = "";
    this.input.value = "";
    if (this.root.hasAttribute("data-cloth")) this.veil.cut();
    this.#render();
    return this.items.findIndex(li => li.dataset.value === value);
  }

  #toggle(value, { from }) {
    const on = !this.value.has(value);
    if (on) this.value.add(value); else this.value.delete(value);
    if (from === "list" && this.query) {
      // picked from a search: clear it, back to the whole list
      this.query = "";
      this.input.value = "";
      if (this.root.hasAttribute("data-cloth")) this.veil.cut();
      this.#render();
      this.#activate(this.items.findIndex(li => li.dataset.value === value));
    } else {
      if (this.root.hasAttribute("data-cloth")) this.veil.cut();
      this.items.forEach(li => {
        if (li.dataset.value !== value) return;
        li.setAttribute("aria-selected", String(on));
        const box = li.querySelector(".gc__input");
        if (box) box.checked = on;
      });
    }
    this.#chips(on ? value : null, on ? null : value);
    this.o.onChange?.([...this.value]);
    if (from === "chip" && !this.isOpen) this.veil.prerender();
  }

  // ---------------------------------------------------------------- drawing

  #reset() {
    this.query = "";
    if (!this.multi) this.#showValue(); else this.input.value = "";
    this.#render();
    const sel = this.multi ? -1 : this.items.findIndex(li => li.dataset.value === this.value);
    this.#activate(sel >= 0 ? sel : -1);
  }

  #matches() {
    const q = this.query.toLowerCase();
    if (!q) return this.options;
    // starts-with first, then contains
    const hit = this.options.filter(o => o.label.toLowerCase().includes(q));
    return [...hit.filter(o => o.label.toLowerCase().startsWith(q)), ...hit.filter(o => !o.label.toLowerCase().startsWith(q))];
  }

  #render() {
    const q = this.query, svg = this.svg;
    const matches = this.#matches();
    const lit = label => {
      const i = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1;
      return i < 0 ? esc(label) : `${esc(label.slice(0, i))}<mark class="cb__hl">${esc(label.slice(i, i + q.length))}</mark>${esc(label.slice(i + q.length))}`;
    };
    let html = "", group = null, n = 0;
    for (const o of matches) {
      if (!q && o.group && o.group !== group) { group = o.group; html += `<li class="cb__group" role="presentation">${esc(group)}</li>`; }
      const sel = this.multi ? this.value.has(o.value) : this.value === o.value;
      const lead = this.multi
        ? `<span class="gc gc--sm" aria-hidden="true"><input class="gc__input" type="checkbox" tabindex="-1"${sel ? " checked" : ""} /><span class="gc__box"><span class="gc__ink"></span></span>` +
          `<svg class="gc__tick" viewBox="0 0 24 24"><path pathLength="1" d="M5 14L8.5 17.5L19 6.5" /></svg></span>` + (o.dot ? `<span class="cb__dot" style="--dot:${esc(o.dot)}"></span>` : "")
        : (o.lead || "");
      html += `<li class="cb__option" role="option" id="${this.list.id}-${n++}" data-value="${esc(o.value)}" aria-selected="${sel}">${lead}` +
        `<span class="cb__label">${lit(o.label)}</span>${o.meta ? `<span class="cb__meta">${esc(o.meta)}</span>` : ""}</li>`;
    }
    const exact = matches.some(o => o.label.toLowerCase() === q.toLowerCase());
    if (q && this.o.create && !exact) {
      html += `<li class="cb__option" role="option" id="${this.list.id}-${n++}" data-create>${svg(Combobox.PLUS)}<span class="cb__label">${this.o.create.label(`<b>${esc(q)}</b>`)}</span></li>`;
    }
    if (!n) html = `<li class="cb__empty" role="presentation">${this.o.empty(esc(q))}</li>`;
    this.list.innerHTML = html;
    this.items = [...this.list.querySelectorAll(".cb__option")];
    this.o.onRender?.(this.list);
  }

  #activate(i) {
    this.active = i;
    this.items.forEach((li, k) => li.toggleAttribute("data-active", k === i));
    if (i >= 0 && this.isOpen) this.input.setAttribute("aria-activedescendant", this.items[i].id);
    else this.input.removeAttribute("aria-activedescendant");
  }

  /** Single: the field shows the choice (and its avatar). */
  #showValue() {
    if (this.multi) { this.input.value = ""; return; }
    const o = this.options.find(x => x.value === this.value);
    this.input.value = o ? o.label : "";
    if (this.lead) this.lead.innerHTML = o?.lead || "";
    this.o.onRender?.(this.field);
  }

  /** Multiple: chips for the picks; one springs in, or one pops out. */
  #chips(added, removed) {
    if (!this.multi) return;
    const svg = this.svg;
    if (removed != null) {
      const chip = [...this.field.querySelectorAll(".cb__chip")].find(c => c.dataset.value === removed);
      if (chip) { chip.setAttribute("data-leaving", ""); setTimeout(() => { chip.remove(); this.#fit(); }, 140); }
    }
    const have = new Set([...this.field.querySelectorAll(".cb__chip:not([data-leaving])")].map(c => c.dataset.value));
    for (const v of this.value) {
      if (have.has(v)) continue;
      const o = this.options.find(x => x.value === v);
      if (!o) continue;
      const chip = document.createElement("span");
      chip.className = "badge cb__chip";
      chip.dataset.value = v;
      if (o.dot) chip.style.setProperty("--dot", o.dot);    // the chip takes a tint of its colour
      if (v !== added) chip.style.animation = "none";        // only a new pick springs in
      chip.innerHTML = `${o.dot ? `<span class="cb__dot" style="--dot:${esc(o.dot)}"></span>` : ""}${esc(o.label)}` +
        `<button class="badge__remove" type="button" aria-label="Remove ${esc(o.label)}">${svg(Combobox.X)}</button>`;
      this.input.before(chip);
    }
    this.input.placeholder = this.value.size ? "" : this.o.placeholder;
    this.#fit();
  }

  /** The box keeps the field's height in the page; the cloth hangs from its edge. */
  #fit() {
    const h = this.field.offsetHeight;
    this.root.style.setProperty("--cb-h", h + "px");
    this.stage.style.top = h - 15 + "px";
  }
}
