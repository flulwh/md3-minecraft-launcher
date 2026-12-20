import { ClothDrop } from "./cloth-drop";

const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/*
 * context-menu-engine.js — a menu of actions for whatever was right-clicked (see
 * context-menu.css). Needs cloth-drop.js.
 *
 *   const menu = new ContextMenu({
 *     label: "File",
 *     items: [
 *       { id: "open", text: "Open", icon: "<path …/>", kbd: "⌘ O" },
 *       { id: "share", text: "Share", icon, items: [ …a submenu… ] },
 *       { id: "grid", text: "Show grid", icon, checked: true },   // a toggle
 *       { id: "paste", text: "Paste", icon, disabled: true },
 *       { sep: true },
 *       { group: "Arrange" },                                       // a small heading
 *       { id: "trash", text: "Move to trash", icon, danger: true },
 *     ],
 *     onSelect: (item, target) => …,
 *     onOpen: (target, menu) => …,   // last chance to change items (menu.set(id, {…}))
 *   });
 *   menu.bind(area, ".file");            // right-click a .file inside area
 *   menu.bind(canvas, null, ".shape");   // right-click canvas, but not a .shape
 *
 * Opens on right-click, on a long press (touch), and on Shift+F10 or the Menu
 * key for the focused element. It drops from the pointer as cloth and fits
 * itself on screen (opening left of or above the pointer near an edge).
 * Keys: arrows (skipping separators and disabled items), Home/End, Enter or
 * Space to choose, → / ← into and out of a submenu, Escape, typing a letter
 * jumps to the next item starting with it. Focus returns to what it was
 * opened on.
 */
export class ContextMenu {
  static open = null;              // only one at a time, across all of them
  static LONG_PRESS = 450;         // ms
  static MARGIN = 8;               // keep this far from the window's edges

  /**
   * @param {{ items: any[], onSelect?: (item: any, target: HTMLElement) => void, onOpen?: (target: HTMLElement, menu: ContextMenu) => void, label?: string }} options
   */
  constructor({ items, onSelect, onOpen, label = "Actions" }) {
    this.onSelect = onSelect;
    this.onOpen = onOpen;
    this.root = document.createElement("div");
    this.root.className = "fui fui-context-menu cm";   // appended to body: carries its own Fabric Kit scope
    this.root.innerHTML = `
      <div class="cloth cm__cloth" aria-hidden="true"><canvas></canvas></div>
      <div class="cm__body"><div class="cm__inner" inert><div class="cm__menu" role="menu" tabindex="-1" aria-label="${esc(label)}"></div></div></div>
      <div class="cm__sub" data-state="closed" inert><div class="cm__menu" role="menu" tabindex="-1"></div></div>`;
    document.body.append(this.root);
    this.inner = this.root.querySelector(".cm__inner");
    this.sub = this.root.querySelector(".cm__sub");
    this.items = items;
    this.main = this.#level(this.root.querySelector(".cm__inner .cm__menu"), items);
    this.veil = new ClothDrop({
      root: this.root,
      body: this.root.querySelector(".cm__body"),
      inner: this.inner,
      stage: this.root.querySelector(".cm__cloth"),
      canvas: this.root.querySelector(".cm__cloth canvas"),
      tuck: 0,                     // no trigger: it hangs from its own top edge
    });
    this.veil.prerender();
    this.subLevel = null;
    this.grace = null;
    this.token = 0;

    this.sub.addEventListener("pointerenter", () => { this.grace = null; });
    this.main.menu.addEventListener("pointerleave", () => { if (!this.subLevel) this.#activate(this.main, -1); });
    this.root.addEventListener("contextmenu", e => e.preventDefault());
    this.#global();
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  /** Change an item (text, checked, disabled…) by id; the menu redraws. */
  set(id, patch) {
    const walk = list => list.forEach(it => { if (it.id === id) Object.assign(it, patch); if (it.items) walk(it.items); });
    walk(this.items);
    this.main = this.#level(this.main.menu, this.items);
    this.veil.prerender();
  }

  // ------------------------------------------------------------ binding

  /**
   * @param {HTMLElement} area
   * @param {string | null} [selector]
   * @param {string | null} [ignore]
   */
  bind(area, selector = null, ignore = null) {
    const targetOf = e => {
      if (ignore && e.target.closest(ignore)) return null;
      if (!selector) return area;
      const t = e.target.closest(selector);
      return t && area.contains(t) ? t : null;
    };
    area.addEventListener("contextmenu", e => {
      const t = targetOf(e);
      if (!t) return;
      e.preventDefault();
      // a long press already opened it (Android fires both)
      if (this.isOpen && performance.now() - this.openedAt < 700) return;
      this.openAt(e.clientX, e.clientY, t);
    });
    area.addEventListener("keydown", e => {
      if (!(e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) return;
      const t = targetOf(e);
      if (!t) return;
      e.preventDefault();
      const r = (selector ? t : document.activeElement || t).getBoundingClientRect();
      this.openAt(r.left + Math.min(24, r.width / 2), r.top + Math.min(r.height, 28), t, { keyboard: true });
    });
    // touch: a long press, without the page's own callout or selection
    area.addEventListener("pointerdown", e => {
      if (e.pointerType !== "touch") return;
      const t = targetOf(e);
      if (!t) return;
      const x0 = e.clientX, y0 = e.clientY;
      const timer = setTimeout(() => { done(); this.openAt(x0, y0, t); }, ContextMenu.LONG_PRESS);
      const move = ev => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) done(); };
      const done = () => {
        clearTimeout(timer);
        area.removeEventListener("pointermove", move);
        area.removeEventListener("pointerup", done);
        area.removeEventListener("pointercancel", done);
      };
      area.addEventListener("pointermove", move);
      area.addEventListener("pointerup", done);
      area.addEventListener("pointercancel", done);
    });
    return this;
  }

  // ------------------------------------------------------------ open / close

  openAt(x, y, target, { keyboard = false } = {}) {
    // where focus goes back to on close (opened again over a menu: where that one's went)
    const active = document.activeElement, over = [ContextMenu.open, this].find(m => m?.root.contains(active));
    const returnTo = over ? over.returnTo : active;
    if (ContextMenu.open && ContextMenu.open !== this) ContextMenu.open.close({ instant: true, focus: false });
    if (this.isOpen || this.root.hasAttribute("data-closing")) this.close({ instant: true, focus: false });
    const token = ++this.token;
    this.target = target;
    this.returnTo = returnTo;
    this.onOpen?.(target, this);

    // fit on screen: open left of / above the pointer when it wouldn't fit
    const M = ContextMenu.MARGIN, vw = innerWidth, vh = innerHeight;
    const W = this.root.offsetWidth, H = this.root.querySelector(".cm__body").offsetHeight;
    const left = x + W > vw - M ? Math.max(M, x - W) : x;
    const top = y + H > vh - M ? Math.max(M, y - H) : y;
    this.root.style.left = left + "px";
    this.root.style.top = top + "px";
    this.root.style.setProperty("--ox", x - left + "px");
    this.root.style.setProperty("--oy", y - top + "px");
    // the submenu goes to the left if there's no room for it on the right
    this.root.toggleAttribute("data-flip", left + W + 4 + 196 > vw - M);

    ContextMenu.open = this;
    this.openedAt = performance.now();
    target.setAttribute("data-context", "");
    this.root.setAttribute("data-open", "");
    this.inner.inert = false;
    this.veil.snap(false);           // from nothing: it drops from the pointer
    this.veil.show();
    this.main.menu.focus({ preventScroll: true });
    this.#activate(this.main, keyboard ? this.#step(this.main, -1, 1) : -1);
    return token;
  }

  close({ instant = false, focus = true } = {}) {
    if (!this.isOpen && !this.root.hasAttribute("data-closing")) return;
    const token = ++this.token;
    this.#closeSub(true);
    this.root.removeAttribute("data-open");
    this.inner.inert = true;
    this.target?.removeAttribute("data-context");
    if (ContextMenu.open === this) ContextMenu.open = null;
    if (focus && this.returnTo?.isConnected) this.returnTo.focus({ preventScroll: true });
    const finish = () => {
      this.root.removeAttribute("data-closing");
      this.veil.snap(false);
      this.#activate(this.main, -1);
      this.veil.prerender();
    };
    if (instant || this.veil.reduce.matches) { clearTimeout(this.closeT); finish(); return; }
    // a quick, quiet exit: leaving shouldn't be a show
    this.root.setAttribute("data-closing", "");
    clearTimeout(this.closeT);
    this.closeT = setTimeout(() => { if (token === this.token) finish(); }, 130);
  }

  // ------------------------------------------------------------ levels

  #level(menu, items) {
    const lv = { menu, items: [], active: -1 };
    menu.innerHTML = "";
    const svg = (d, cls = "icon") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    for (const it of items) {
      if (it.sep) { menu.insertAdjacentHTML("beforeend", `<div class="cm__sep" role="separator"></div>`); continue; }
      if (it.group) { menu.insertAdjacentHTML("beforeend", `<div class="cm__group" role="presentation">${esc(it.group)}</div>`); continue; }
      const el = document.createElement("div");
      el.className = "cm__item";
      el.id = `cm-${ContextMenu.#uid++}`;
      const toggle = typeof it.checked === "boolean";
      el.setAttribute("role", toggle ? "menuitemcheckbox" : "menuitem");
      if (toggle) el.setAttribute("aria-checked", String(it.checked));
      if (it.disabled) el.setAttribute("aria-disabled", "true");
      if (it.danger) el.dataset.danger = "";
      if (it.items) { el.setAttribute("aria-haspopup", "menu"); el.setAttribute("aria-expanded", "false"); }
      const end = it.items ? svg(ContextMenu.CHEVRON)
        : toggle ? (it.checked ? svg(ContextMenu.TICK, "icon cm__tick") : "")
        : it.kbd ? `<span class="cm__kbd">${esc(it.kbd)}</span>` : "";
      el.innerHTML = `${it.icon ? svg(it.icon) : ""}<span class="cm__label">${esc(it.text)}</span>${end}`;
      menu.append(el);
      lv.items.push({ it, el });
    }
    if (!menu._wired) {
      menu._wired = true;
      menu.addEventListener("pointermove", e => this.#onHover(menu._lv, e));
      menu.addEventListener("click", e => {
        const el = e.target.closest(".cm__item");
        if (el) this.#choose(menu._lv, menu._lv.items.findIndex(x => x.el === el));
      });
      menu.addEventListener("keydown", e => this.#onKey(menu._lv, e));
    }
    menu._lv = lv;
    return lv;
  }
  static #uid = 0;

  #activate(lv, i) {
    lv.active = i;
    lv.items.forEach((x, k) => x.el.toggleAttribute("data-active", k === i));
    if (i >= 0) lv.menu.setAttribute("aria-activedescendant", lv.items[i].el.id);
    else lv.menu.removeAttribute("aria-activedescendant");
  }

  /** The next enabled item from i, going `dir` (wraps). */
  #step(lv, i, dir) {
    const n = lv.items.length;
    for (let k = 1; k <= n; k++) {
      const j = (((i + dir * k) % n) + n) % n;
      if (!lv.items[j].it.disabled) return j;
    }
    return -1;
  }

  // ------------------------------------------------------------ hover intent

  #onHover(lv, e) {
    const el = e.target.closest(".cm__item");
    if (!el) return;
    const i = lv.items.findIndex(x => x.el === el);
    const dis = lv.items[i].it.disabled;
    if (lv !== this.main) { if (i !== lv.active) this.#activate(lv, dis ? -1 : i); return; }

    const pt = [e.clientX, e.clientY];
    const last = this.lastHover;
    this.lastHover = { i, pt };
    // heading for the open submenu: rows crossed inside the safe triangle
    // don't take it away (for up to 300ms)
    if (this.subLevel && this.grace) {
      if (performance.now() < this.grace.until && inTriangle(pt, this.grace.tri)) return;
      this.grace = null;
    }
    if (i === lv.active) return;
    const parent = this.subLevel?.parent;
    if (parent && last && lv.items[last.i] === parent) {
      const r = this.sub.getBoundingClientRect();
      const edge = this.root.hasAttribute("data-flip") ? r.right : r.left;
      const tri = [[last.pt[0], last.pt[1]], [edge, r.top - 8], [edge, r.bottom + 8]];
      if (inTriangle(pt, tri)) { this.grace = { tri, until: performance.now() + 300 }; return; }
    }
    this.#activate(lv, dis ? -1 : i);
    if (!dis && lv.items[i].it.items) this.#openSub(i);
    else this.#closeSub();
  }

  // ------------------------------------------------------------ choosing

  #choose(lv, i) {
    const x = lv.items[i];
    if (!x || x.it.disabled) return;
    if (x.it.items) { this.#openSub(i, true); return; }
    if (typeof x.it.checked === "boolean") {
      x.it.checked = !x.it.checked;
      this.set(x.it.id, {});       // redraw with the new tick
    }
    const target = this.target;
    this.close();
    this.onSelect?.(x.it, target);
  }

  // ------------------------------------------------------------ submenu

  #openSub(i, focus = false) {
    const parent = this.main.items[i];
    if (!this.subLevel || this.subLevel.parent !== parent) {
      this.#closeSub(true);
      this.subLevel = this.#level(this.sub.querySelector(".cm__menu"), parent.it.items);
      this.subLevel.parent = parent;
      this.sub.querySelector(".cm__menu").setAttribute("aria-label", parent.it.text);
      // its first row level with the parent row; kept on screen
      const rootTop = this.root.getBoundingClientRect().top;
      let top = parent.el.getBoundingClientRect().top - rootTop - 5;
      const h = this.sub.offsetHeight, M = ContextMenu.MARGIN;
      top = Math.min(top, innerHeight - M - h - rootTop);
      this.sub.style.top = top + "px";
      this.sub.style.transformOrigin = `${this.root.hasAttribute("data-flip") ? "100%" : "0"} ${parent.el.getBoundingClientRect().top - rootTop - top + 16}px`;
      this.#activate(this.subLevel, -1);
      parent.el.setAttribute("aria-expanded", "true");
      this.sub.inert = false;
      this.sub.dataset.state = "open";
    }
    if (focus) { this.subLevel.menu.focus({ preventScroll: true }); this.#activate(this.subLevel, this.#step(this.subLevel, -1, 1)); }
  }

  #closeSub(instant = false) {
    const lv = this.subLevel;
    if (!lv) return;
    this.subLevel = null;
    this.grace = null;
    lv.parent.el.setAttribute("aria-expanded", "false");
    this.sub.inert = true;
    if (instant) {
      this.sub.style.transition = "none";
      this.sub.dataset.state = "closed";
      void this.sub.offsetWidth;
      this.sub.style.transition = "";
    } else {
      this.sub.dataset.state = "closed";
    }
  }

  // ------------------------------------------------------------ keys

  #onKey(lv, e) {
    const n = lv.items.length, a = lv.active;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      this.#activate(lv, this.#step(lv, a < 0 && e.key === "ArrowDown" ? -1 : a < 0 ? 0 : a, e.key === "ArrowDown" ? 1 : -1));
      if (lv === this.main) this.#closeSub();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      this.#activate(lv, e.key === "Home" ? this.#step(lv, -1, 1) : this.#step(lv, 0, -1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      this.#choose(lv, a);
    } else if (e.key === "ArrowRight" && lv === this.main && lv.items[a]?.it.items) {
      e.preventDefault();
      this.#openSub(a, true);
    } else if ((e.key === "ArrowLeft" || e.key === "Escape") && lv !== this.main) {
      e.preventDefault();
      this.#closeSub();
      this.main.menu.focus({ preventScroll: true });
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.key === "Tab") {
      e.preventDefault();
      this.close();
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const ch = e.key.toLowerCase();
      for (let k = 1; k <= n; k++) {
        const i = ((a < 0 ? -1 : a) + k + n) % n;
        const it = lv.items[i].it;
        if (!it.disabled && it.text.toLowerCase().startsWith(ch)) { this.#activate(lv, i); break; }
      }
    }
  }

  // ------------------------------------------------------------ page-wide

  // (each menu listens for itself, acting only while it's the open one: the
  // same as one page-wide set of listeners, but a menu that's taken down
  // again, as React's Strict Mode does, takes its own with it)
  #global() {
    const away = () => { if (ContextMenu.open === this) this.close({ focus: false }); };
    // a press anywhere else closes it (a right-click elsewhere then reopens it there)
    document.addEventListener("pointerdown", e => {
      const m = ContextMenu.open;
      if (m === this && !m.root.contains(e.target)) m.close({ focus: false, instant: e.button === 2 });
    }, true);
    addEventListener("blur", away);
    addEventListener("resize", away);
    addEventListener("scroll", away, true);
  }

  /** Taken down (mount() removes its listeners and its element on <body>): stop its timers. */
  destroy() {
    if (ContextMenu.open === this) ContextMenu.open = null;
    clearTimeout(this.closeT);
    clearTimeout(this.veil.preT);
    cancelAnimationFrame(this.veil.raf);
    cancelAnimationFrame(this.veil.craf);
    cancelAnimationFrame(this.veil.uraf);
    this.veil.token++;
  }
}

ContextMenu.CHEVRON = `<path d="M9.00005 6C9.00005 6 15 10.4189 15 12C15 13.5812 9 18 9 18" />`;
ContextMenu.TICK = `<path d="M5 14L8.5 17.5L19 6.5" />`;

/** Point-in-triangle (sign of the three edge cross products). */
export function inTriangle([px, py], [[ax, ay], [bx, by], [cx, cy]]) {
  const s1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const s2 = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  const s3 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}
