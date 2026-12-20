import { ClothDrop } from "./cloth-drop";
import { inTriangle } from "./context-menu-engine";

/*
 * dropdown-engine.js — Dropdown menu (dropdown.css). Moved out of dropdown.html so it can be used anywhere.
 */

// (on the original page these two came from the page's script; an item's
// `icon` is now its SVG's inner markup, like the context menu's)
const MORE = `<path d="M9.00005 6C9.00005 6 15 10.4189 15 12C15 13.5812 9 18 9 18" />`;
const svg = (d, cls = "icon") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
let menus = 0;   // each menu's items get ids of their own (two menus can share item ids)

/**
 * DropdownMenu: a trigger-anchored menu of actions with one level of
 * submenus.
 *  - The menu drops open as cloth and collapses plainly (cloth-drop.js).
 *  - Submenus open the instant their row is hovered (no timer) and fade/scale
 *    out of that row; moving diagonally toward an open submenu is protected
 *    by a safe triangle, so crossing other rows on the way doesn't close it.
 *  - Keys: arrows move (skipping separators), Home/End, Enter/Space choose,
 *    ArrowRight/ArrowLeft enter/leave a submenu, Escape steps back out,
 *    typing jumps to the next item starting with that letter.
 */
export class DropdownMenu {
  /**
   * @param {HTMLElement} root
   * @param {{ items: any[], onSelect?: (item: any) => void }} options
   */
  constructor(root, { items, onSelect }) {
    this.root = root;
    this.onSelect = onSelect;
    this.ids = `dd${++menus}`;
    // the submenu's listeners are added later, as it first opens: taken off in destroy()
    this.ac = new AbortController();
    this.trigger = root.querySelector(".dd__trigger");
    this.sub = root.querySelector(".dd__sub");
    this.inner = root.querySelector(".dd__inner");

    this.main = this.#level(root.querySelector(".dd__inner .dd__menu"), items);
    this.main.veil = new ClothDrop({
      root,
      body: root.querySelector(".dd__body"),
      inner: this.inner,
      stage: root.querySelector(".dd__cloth"),
      canvas: root.querySelector(".dd__cloth canvas"),
      onHidden: () => { this.#activate(this.main, -1); this.main.veil.prerender(); },
    });
    this.main.veil.prerender();
    this.subLevel = null;   // the open submenu's level
    this.grace = null;      // safe triangle while heading for the submenu

    this.trigger.addEventListener("click", () => this.toggle());
    this.trigger.addEventListener("keydown", e => {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key) && !this.isOpen) {
        e.preventDefault();
        this.open({ focusFirst: e.key !== "ArrowUp", focusLast: e.key === "ArrowUp" });
      }
    });
    this.sub.addEventListener("pointerenter", () => { this.grace = null; });
    document.addEventListener("pointerdown", e => {
      if (this.isOpen && !root.contains(e.target)) this.close({ focus: false });
    });
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  /** One menu level: its items in `menu`, hover/click/keys wired up. */
  #level(menu, items) {
    const lv = { menu, items: [], active: -1 };
    menu.innerHTML = "";
    for (const it of items) {
      if (it.sep) { menu.insertAdjacentHTML("beforeend", `<div class="dd__sep" role="separator"></div>`); continue; }
      const el = document.createElement("div");
      el.className = "dd__item";
      el.id = `${this.ids}-${it.id}`;
      el.setAttribute("role", "menuitem");
      if (it.danger) el.dataset.danger = "";
      if (it.items) { el.setAttribute("aria-haspopup", "menu"); el.setAttribute("aria-expanded", "false"); }
      el.innerHTML = `${svg(it.icon || "")}<span class="dd__item-label">${esc(it.text)}</span>` +
        (it.items ? svg(MORE, "icon icon--sm") : it.kbd ? `<span class="dd__kbd">${esc(it.kbd)}</span>` : "");
      menu.append(el);
      lv.items.push({ ...it, el });
    }
    const { signal } = this.ac;
    menu.addEventListener("pointermove", e => this.#onHover(lv, e), { signal });
    menu.addEventListener("click", e => {
      const el = e.target.closest(".dd__item");
      if (el) this.#choose(lv, lv.items.findIndex(x => x.el === el));
    }, { signal });
    menu.addEventListener("keydown", e => this.#onKey(lv, e), { signal });
    return lv;
  }

  open({ focusFirst = false, focusLast = false } = {}) {
    if (this.isOpen) return;
    this.root.setAttribute("data-open", "");
    this.trigger.setAttribute("aria-expanded", "true");
    this.inner.inert = false;
    this.main.veil.show();          // the cloth uses the prepared, un-highlighted menu
    this.main.menu.focus({ preventScroll: true });
    if (focusFirst) this.#activate(this.main, 0);
    if (focusLast) this.#activate(this.main, this.main.items.length - 1);
  }

  close({ focus = true } = {}) {
    if (!this.isOpen) return;
    this.#closeSub();
    this.root.removeAttribute("data-open");
    this.trigger.setAttribute("aria-expanded", "false");
    this.inner.inert = true;
    this.main.veil.hide();
    if (focus) this.trigger.focus({ preventScroll: true });
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  #activate(lv, i) {
    lv.active = i;
    lv.items.forEach((it, k) => it.el.toggleAttribute("data-active", k === i));
    if (i >= 0) lv.menu.setAttribute("aria-activedescendant", lv.items[i].el.id);
    else lv.menu.removeAttribute("aria-activedescendant");
  }

  // ---------- hover intent

  #onHover(lv, e) {
    const el = e.target.closest(".dd__item");
    if (!el) return;
    const i = lv.items.findIndex(x => x.el === el);
    if (lv !== this.main) { if (i !== lv.active) this.#activate(lv, i); return; }

    const pt = [e.clientX, e.clientY];
    const last = this.lastHover;
    this.lastHover = { i, pt };

    // On the way to the open submenu: rows crossed inside the safe triangle
    // don't steal it (for up to 300ms, then normal hover resumes)
    if (this.subLevel && this.grace) {
      if (performance.now() < this.grace.until && inTriangle(pt, this.grace.tri)) return;
      this.grace = null;
    }
    if (i === lv.active) return;
    const parent = this.subLevel?.parent;
    if (parent && last && lv.items[last.i] === parent) {
      // just left the parent row: the triangle runs from the last point on
      // that row to the submenu's near edge
      const r = this.sub.getBoundingClientRect();
      const tri = [[last.pt[0] - 2, last.pt[1]], [r.left, r.top - 8], [r.left, r.bottom + 8]];
      if (inTriangle(pt, tri)) { this.grace = { tri, until: performance.now() + 300 }; return; }
    }
    this.#activate(lv, i);
    if (lv.items[i].items) this.#openSub(i);
    else this.#closeSub();
  }

  // ---------- submenu

  #choose(lv, i) {
    const it = lv.items[i];
    if (!it) return;
    if (it.items) { this.#openSub(i, true); return; }
    this.onSelect?.(it);
    this.close();
  }

  #openSub(i, focus = false) {
    const parent = this.main.items[i];
    if (!this.subLevel || this.subLevel.parent !== parent) {
      this.#closeSub(true);
      this.subLevel = parent.sub ??= this.#level(this.sub.querySelector(".dd__menu"), parent.items);
      this.subLevel.parent = parent;
      // hang it off its row: first submenu row level with the parent row
      const top = parent.el.getBoundingClientRect().top - this.root.getBoundingClientRect().top - 6;
      this.sub.style.top = top + "px";
      this.#activate(this.subLevel, -1);
      parent.el.setAttribute("aria-expanded", "true");
      this.sub.inert = false;
      this.sub.dataset.state = "open";
    }
    if (focus) { this.subLevel.menu.focus({ preventScroll: true }); this.#activate(this.subLevel, 0); }
  }

  #closeSub(instant = false) {
    const lv = this.subLevel;
    if (!lv) return;
    this.subLevel = null;
    this.grace = null;
    lv.parent.el.setAttribute("aria-expanded", "false");
    this.sub.inert = true;
    if (instant) {
      // swapping straight to another submenu: no exit animation
      this.sub.style.transition = "none";
      this.sub.dataset.state = "closed";
      void this.sub.offsetWidth;
      this.sub.style.transition = "";
    } else {
      this.sub.dataset.state = "closed";
    }
  }

  // ---------- keys

  #onKey(lv, e) {
    const n = lv.items.length;
    const moves = { ArrowDown: lv.active + 1, ArrowUp: lv.active < 0 ? n - 1 : lv.active - 1, Home: 0, End: n - 1 };
    if (e.key in moves) {
      e.preventDefault();
      this.#activate(lv, (moves[e.key] + n) % n);
      if (lv === this.main) this.#closeSub();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      this.#choose(lv, lv.active);
    } else if (e.key === "ArrowRight" && lv === this.main && lv.items[lv.active]?.items) {
      e.preventDefault();
      this.#openSub(lv.active, true);
    } else if ((e.key === "ArrowLeft" || e.key === "Escape") && lv !== this.main) {
      e.preventDefault();
      this.#closeSub();
      this.main.menu.focus({ preventScroll: true });
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.key === "Tab") {
      this.close({ focus: false });
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const ch = e.key.toLowerCase();
      for (let k = 1; k <= n; k++) {
        const i = ((lv.active < 0 ? -1 : lv.active) + k + n) % n;
        if (lv.items[i].text.toLowerCase().startsWith(ch)) { this.#activate(lv, i); break; }
      }
    }
  }

  /** Taken down (mount() removes its listeners): stop the cloth's timers. */
  destroy() {
    this.ac.abort();          // the submenu's listeners, added after set-up
    this.#closeSub(true);     // (the submenu isn't the set-up's, so mount() wouldn't put it back)
    const v = this.main.veil;
    clearTimeout(v.preT);
    cancelAnimationFrame(v.raf);
    cancelAnimationFrame(v.craf);
    cancelAnimationFrame(v.uraf);
    v.token++;
  }
}
