/*
 * command-engine.js — Command menu (command.css). Moved out of command.html so it can be used anywhere.
 * (Fabric Kit: components/fabricui/command.tsx renders the markup and starts it.
 * The commands and their icons, which were the page's GROUPS and ICONS, and
 * the page's esc / match / highlight helpers, come in here.)
 */
import { ClothDrop } from "./cloth-drop";

let menus = 0;   // each menu's ids are its own (two menus can share item ids)
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/**
 * Match `q` against a label: a run of the query inside the label scores best,
 * then a word start, then the letters in order anywhere (so "nwp" finds
 * "New project"). Returns the matched positions (for highlighting) or null.
 */
function match(label, q) {
  if (!q) return [];
  const l = label.toLowerCase();
  const at = l.indexOf(q);
  if (at >= 0) return Array.from({ length: q.length }, (_, i) => at + i);
  const pos = [];
  let j = 0;
  for (let i = 0; i < l.length && j < q.length; i++) if (l[i] === q[j]) { pos.push(i); j++; }
  return j === q.length ? pos : null;
}

function highlight(label, pos) {
  if (!pos.length) return esc(label);
  const set = new Set(pos);
  return [...label].map((ch, i) => (set.has(i) ? `<mark>${esc(ch)}</mark>` : esc(ch))).join("");
}

/**
 * CommandMenu: opens from its trigger or ⌘K / Ctrl+K (which also closes it).
 * Focus sits in the search field; ↑↓ move the highlight (wrapping), Enter
 * runs it, Escape or the backdrop close. The pointer highlights on move, not
 * on enter, so a list scrolling under a still cursor doesn't steal it.
 */
export class CommandMenu {
  /**
   * @param {HTMLElement} root the .cmd element
   * @param {{ trigger: HTMLElement, backdrop: HTMLElement, groups: { name: string, items: { id: string, label: string, icon?: string, keys?: string[], words?: string, href?: string }[] }[], icons?: Record<string, string>, onRun?: (item: any) => void, onOpenChange?: (open: boolean) => void }} options
   *   groups: the commands (an item's icon names one of `icons`: inner SVG markup on the 24 grid)
   */
  constructor(root, { trigger, backdrop, groups, icons = {}, onRun, onOpenChange }) {
    Object.assign(this, { root, trigger, backdrop, onRun, onOpenChange });
    this.ids = `cmd${++menus}`;
    this.groupsData = groups;
    this.icons = icons;
    this.input = root.querySelector(".cmd__input");
    this.list = root.querySelector(".cmd__list");
    this.content = root.querySelector(".cmd__content");
    this.inner = root.querySelector(".cmd__inner");
    this.#build();
    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".cmd__body"),
      inner: this.inner,
      stage: root.querySelector(".cmd__cloth"),
      canvas: root.querySelector(".cmd__cloth canvas"),
      tuck: 0,
      onHidden: () => { this.#reset(); this.veil.prerender(); },
    });
    this.#reset();
    this.veil.prerender();

    trigger.addEventListener("click", () => this.open());
    backdrop.addEventListener("click", () => this.close());
    this.input.addEventListener("input", () => { this.veil.cut(); this.#filter(); });
    this.input.addEventListener("keydown", e => this.#onKey(e));
    this.list.addEventListener("pointerenter", () => this.#scrollable());
    this.list.addEventListener("wheel", () => this.#scrollable(), { passive: true });
    // Highlight on a pointer that really moved. The browser also fires moves
    // when the menu opens or the results change under a resting cursor; those
    // repeat the last position and mustn't steal the highlight. (This runs
    // before the document-level listener below records the new position.)
    this.content.addEventListener("pointermove", e => {
      if (this.ptr && this.ptr[0] === e.clientX && this.ptr[1] === e.clientY) return;
      const o = e.target.closest(".cmd__option");
      if (o) this.#setActive(this.visible.indexOf(o), false);
    });
    document.addEventListener("pointermove", e => { this.ptr = [e.clientX, e.clientY]; }, { passive: true });
    this.content.addEventListener("click", e => {
      const o = e.target.closest(".cmd__option");
      if (o) this.#run(o);
    });
    document.addEventListener("keydown", e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (this.isOpen) this.close(); else this.open();
      }
    });
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  open() {
    if (this.isOpen) return;
    this.#reset();
    this.root.setAttribute("data-open", "");
    // a dialog only while it's open (closed, it's nothing to find)
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.backdrop.dataset.state = "open";
    this.inner.inert = false;
    this.veil.pop();
    this.input.focus({ preventScroll: true });
    this.onOpenChange?.(true);
  }

  close() {
    if (!this.isOpen) return;
    this.root.removeAttribute("data-open");
    this.root.removeAttribute("role");
    this.root.removeAttribute("aria-modal");
    this.backdrop.dataset.state = "closed";
    this.inner.inert = true;
    this.veil.unpop();
    this.trigger.focus({ preventScroll: true });
    this.onOpenChange?.(false);
  }

  /** (Fabric Kit) Stop the cloth's timers and frames when the component goes. */
  destroy() {
    const v = this.veil;
    v.token++;
    clearTimeout(v.preT); clearTimeout(v.fadeT);
    cancelAnimationFrame(v.raf); cancelAnimationFrame(v.craf); cancelAnimationFrame(v.uraf);
  }

  #build() {
    this.options = [];
    this.groups = this.groupsData.map((g, gi) => {
      const el = document.createElement("div");
      el.className = "cmd__group";
      el.setAttribute("role", "group");
      el.setAttribute("aria-labelledby", `${this.ids}-g${gi}`);
      el.innerHTML = `<div class="cmd__heading" id="${this.ids}-g${gi}">${esc(g.name)}</div>`;
      for (const it of g.items) {
        const o = document.createElement("div");
        o.className = "cmd__option";
        o.id = `${this.ids}-${it.id}`;
        o.setAttribute("role", "option");
        o.setAttribute("aria-selected", "false");
        o.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${this.icons[it.icon] ?? ""}</svg>
          <span class="label">${esc(it.label)}</span>
          ${it.keys ? `<span class="keys" aria-hidden="true">${it.keys.map(k => `<kbd>${esc(k)}</kbd>`).join("")}</span>` : ""}`;
        o.item = it;
        el.append(o);
        this.options.push(o);
      }
      this.content.append(el);
      return el;
    });
    this.empty = document.createElement("div");
    this.empty.className = "cmd__empty";
    this.empty.textContent = "No results";
    this.empty.hidden = true;
    this.content.append(this.empty);
  }

  #scrollable() { this.list.setAttribute("data-scroll", ""); }

  #reset() {
    this.list.removeAttribute("data-scroll");
    this.list.scrollTop = 0;
    this.input.value = "";
    this.#filter(true);
  }

  #filter(instant = false) {
    const q = this.input.value.trim().toLowerCase();
    this.visible = [];
    for (const o of this.options) {
      const it = o.item;
      let pos = match(it.label, q);
      // no hit in the label: try its keywords (shown matched, but nothing to highlight)
      if (!pos && q && it.words && it.words.split(" ").some(w => w.startsWith(q))) pos = [];
      o.hidden = !pos;
      o.querySelector(".label").innerHTML = highlight(it.label, pos || []);
      if (pos) this.visible.push(o);
    }
    this.groups.forEach(g => { g.hidden = !g.querySelector(".cmd__option:not([hidden])"); });
    this.empty.hidden = this.visible.length > 0;
    this.#setActive(0, true);
    this.#fitHeight(instant);
  }

  /* The list's height follows its results (capped; scrolls beyond). */
  #fitHeight(instant) {
    const h = Math.min(this.content.offsetHeight, 316);
    if (instant) this.list.style.transition = "none";
    this.list.style.height = h + "px";
    if (instant) { void this.list.offsetHeight; this.list.style.transition = ""; }
  }

  #setActive(i, scroll = true) {
    if (i < 0 || !this.visible.length) {
      this.active?.setAttribute("aria-selected", "false");
      this.active = null;
      this.input.removeAttribute("aria-activedescendant");
      return;
    }
    const o = this.visible[i];
    if (o === this.active) return;
    this.active?.setAttribute("aria-selected", "false");
    o.setAttribute("aria-selected", "true");
    this.active = o;
    this.input.setAttribute("aria-activedescendant", o.id);
    if (scroll) {
      // keep it in view; at the top, show its group heading too
      const top = this.visible.indexOf(o) === 0 ? 0 : o.offsetTop - 6, bottom = o.offsetTop + o.offsetHeight + 6;
      const st = this.list.scrollTop, h = this.list.clientHeight || 316;
      if (top < st || bottom > st + h) this.#scrollable();
      if (top < st) this.list.scrollTop = top;
      else if (bottom > st + h) this.list.scrollTop = bottom - h;
    }
  }

  #onKey(e) {
    const n = this.visible.length, i = this.visible.indexOf(this.active);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this.veil.cut();
      if (n) this.#setActive(((e.key === "ArrowDown" ? i + 1 : i - 1) + n) % n);
    } else if (e.key === "Home" && n) { e.preventDefault(); this.veil.cut(); this.#setActive(0); }
    else if (e.key === "End" && n) { e.preventDefault(); this.veil.cut(); this.#setActive(n - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (this.active) this.#run(this.active); }
    else if (e.key === "Escape") { e.preventDefault(); this.close(); }
    else if (e.key === "Tab") e.preventDefault(); // the field is the only stop: focus stays put
  }

  #run(o) {
    const it = o.item;
    this.close();
    this.onRun?.(it);
  }
}
