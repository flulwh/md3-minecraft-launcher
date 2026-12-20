/*
 * calendar-engine.js — the calendar that drops open like fabric (calendar.css).
 * Needs cloth-drop.js. Shared by the Calendar and Date picker pages.
 *
 *   new CalendarDropdown(root, { start, end, onChange })            // a range
 *   new CalendarDropdown(root, { mode: "single", start, onChange })  // one date
 *
 * Range: first click sets the start, second click sets the end and closes.
 * Clicking a day before the start restarts the range from that day.
 * Closing mid-pick (Esc / outside click) restores the last full range.
 *
 * Single: a click picks the date and closes. `start` may be left out (no
 * date yet: the trigger shows `placeholder`). Buttons in the panel with
 * data-preset="<days from today>" pick that day (Today 0, Tomorrow 1, …).
 *
 * (Fabric Kit: components/fabricui/calendar.tsx renders the markup and starts it.)
 */
import { ClothDrop } from "./cloth-drop";

export class CalendarDropdown {
  /**
   * @param {HTMLElement} root the .cal element
   * @param {{ start?: Date | null, end?: Date | null, onChange?: (value: any) => void, mode?: "range" | "single", placeholder?: string }} [options]
   */
  constructor(root, { start, end, onChange, mode = "range", placeholder = "Pick a date" } = {}) {
    this.root = root;
    this.onChange = onChange;
    this.single = mode === "single";
    this.placeholder = placeholder;
    this.today = this.#strip(new Date());
    this.start = start || !this.single ? this.#strip(start ?? this.today) : null;
    this.end = this.start && this.#strip(this.single ? this.start : end ?? this.start);
    this.pending = false;        // true after the first click of a new range
    this.committed = null;       // range to restore if closed mid-pick
    this.view = this.#monthOf(this.start ?? this.today);

    this.trigger = root.querySelector(".cal__trigger");
    this.inner = root.querySelector(".cal__inner");
    this.grid = root.querySelector("[data-grid]");
    this.monthEl = root.querySelector("[data-month]");
    this.labelEl = root.querySelector("[data-label]");
    this.reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.veil = new ClothDrop({
      root,
      body: root.querySelector(".cal__body"),
      inner: this.inner,
      stage: root.querySelector(".cal__cloth"),
      canvas: root.querySelector(".cal__shade"),
      shadow: root.querySelector(".cal__shadow"),
      // once closed, reset to the start month and get the next drop's cloth ready
      onHidden: () => {
        this.view = this.#monthOf(this.start ?? this.today);
        this.#renderGrid();
        this.veil.prerender();
      },
    });

    this.trigger.addEventListener("click", () => this.toggle());
    root.querySelectorAll("[data-step]").forEach(b =>
      b.addEventListener("click", () => this.shiftMonth(+b.dataset.step))
    );
    this.grid.addEventListener("click", e => {
      const btn = e.target.closest(".day");
      if (btn) this.pick(new Date(+btn.dataset.time));
    });
    // Preview the band while choosing the end date (mouse or keyboard)
    const preview = e => {
      const btn = e.target.closest(".day");
      if (btn && this.pending) this.#paint(new Date(+btn.dataset.time));
    };
    this.grid.addEventListener("pointerover", preview);
    this.grid.addEventListener("focusin", preview);
    this.grid.addEventListener("pointerleave", () => this.pending && this.#paint());
    this.grid.addEventListener("keydown", e => this.#onGridKey(e));
    root.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
      const t = this.today;
      this.pick(new Date(t.getFullYear(), t.getMonth(), t.getDate() + +b.dataset.preset));
    }));

    document.addEventListener("pointerdown", e => {
      if (this.isOpen && !root.contains(e.target)) this.close();
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && this.isOpen) { this.close(); this.trigger.focus(); }
    });

    this.#renderLabel();
    this.#renderGrid();
    this.veil.prerender();
  }

  get isOpen() { return this.root.hasAttribute("data-open"); }

  get value() { return this.start; }

  open() {
    clearTimeout(this.closeTimer);
    this.view = this.#monthOf(this.start ?? this.today);
    this.#renderGrid();
    this.root.setAttribute("data-open", "");
    this.trigger.setAttribute("aria-expanded", "true");
    this.inner.inert = false;
    this.veil.show();
  }

  close() {
    if (this.pending) {
      // Abandoned mid-pick: put the last complete range back
      ({ start: this.start, end: this.end } = this.committed);
      this.pending = false;
      this.#renderLabel();
    }
    this.root.removeAttribute("data-open");
    this.trigger.setAttribute("aria-expanded", "false");
    this.inner.inert = true;
    this.veil.hide();
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  /**
   * (Fabric Kit) Set the value from outside (a controlled component), without
   * calling onChange: a range { start, end }, or a date (single) or null.
   * @param {Date | null | undefined} start
   * @param {Date | null} [end]
   */
  setValue(start, end) {
    this.start = start ? this.#strip(start) : this.single ? null : this.today;
    this.end = this.start && this.#strip(this.single ? this.start : end ?? this.start);
    this.pending = false;
    this.committed = null;
    this.#renderLabel();
    if (!this.isOpen) this.view = this.#monthOf(this.start ?? this.today);
    this.#renderGrid();
    if (!this.isOpen) this.veil.prerender();
  }

  /** (Fabric Kit) Stop its timers and the cloth's frames when the component goes. */
  destroy() {
    clearTimeout(this.closeTimer);
    const v = this.veil;
    v.token++;
    clearTimeout(v.preT); clearTimeout(v.fadeT);
    cancelAnimationFrame(v.raf); cancelAnimationFrame(v.craf); cancelAnimationFrame(v.uraf);
  }

  pick(date) {
    date = this.#strip(date);
    if (this.single) {
      this.start = this.end = date;
      this.onChange?.(date);
      clearTimeout(this.closeTimer);
      this.closeTimer = setTimeout(() => { this.close(); this.trigger.focus(); }, 220);
    } else if (!this.pending || date < this.start) {
      if (!this.pending) this.committed = { start: this.start, end: this.end };
      this.start = date;
      this.end = null;
      this.pending = true;
    } else {
      this.end = date;
      this.pending = false;
      this.committed = null;
      this.onChange?.({ start: this.start, end: this.end });
      clearTimeout(this.closeTimer);
      this.closeTimer = setTimeout(() => { this.close(); this.trigger.focus(); }, 220);
    }

    this.#renderLabel();
    const m = this.#monthOf(date);
    if (m.getTime() !== this.view.getTime()) this.shiftMonth(m < this.view ? -1 : 1);
    else this.#paint();
  }

  shiftMonth(dir, focusDay) {
    this.view = new Date(this.view.getFullYear(), this.view.getMonth() + dir, 1);
    this.#renderGrid(focusDay);
    if (!this.reduceMotion) {
      this.grid.getAnimations().forEach(a => a.cancel());
      this.grid.animate(
        [{ opacity: 0, transform: `translateX(${dir * 8}px)` }, { opacity: 1, transform: "none" }],
        { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
      );
    }
  }

  // ---------- helpers ----------
  #strip(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  #monthOf(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  #fmt(d, weekday) { return d.toLocaleDateString("en-US", { weekday, month: "short", day: "numeric" }); }

  #renderLabel() {
    const el = this.labelEl;
    el.classList.toggle("muted", !this.start);
    if (!this.start) {
      el.textContent = this.placeholder;
    } else if (this.pending) {
      el.innerHTML = "";
      el.append(`${this.#fmt(this.start, "short")} – `);
      const hint = document.createElement("span");
      hint.className = "muted";
      hint.textContent = "end date";
      el.append(hint);
    } else if (this.start.getTime() === this.end.getTime()) {
      el.textContent = this.#fmt(this.start, "long");            // "Monday, Dec 15"
    } else if (this.start.getMonth() === this.end.getMonth() && this.start.getFullYear() === this.end.getFullYear()) {
      el.textContent = `${this.#fmt(this.start)} – ${this.end.getDate()}`;   // "Dec 12 – 16"
    } else {
      el.textContent = `${this.#fmt(this.start)} – ${this.#fmt(this.end)}`;  // "Nov 27 – Dec 1"
    }
  }

  #renderGrid(focusDay) {
    const y = this.view.getFullYear(), m = this.view.getMonth();
    this.monthEl.textContent = this.view.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    const first = new Date(y, m, 1 - new Date(y, m, 1).getDay());
    const frag = document.createDocumentFragment();

    // Always 6 rows so the panel height never jumps between months
    for (let i = 0; i < 42; i++) {
      const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "day";
      b.dataset.time = d.getTime();
      b.tabIndex = -1;
      b.setAttribute("aria-label", d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }));
      if (d.getMonth() !== m) b.dataset.outside = "";
      if (d.getTime() === this.today.getTime()) b.dataset.today = "";
      const face = document.createElement("span");
      face.className = "day__face";
      face.textContent = d.getDate();
      b.appendChild(face);
      frag.appendChild(b);
    }
    this.grid.replaceChildren(frag);
    this.#paint();

    // Roving tabindex: focus lands on the start date, or the 1st of the month
    const target =
      (focusDay && this.grid.querySelector(`[data-time="${focusDay.getTime()}"]`)) ||
      (this.start && this.grid.querySelector(`.day:not([data-outside])[data-time="${this.start.getTime()}"]`)) ||
      this.grid.querySelector(`.day:not([data-outside])[data-time="${this.today.getTime()}"]`) ||
      this.grid.querySelector(".day:not([data-outside])");
    target.tabIndex = 0;
    if (focusDay) target.focus();
  }

  /** Updates range attributes in place (cheap enough to run on every hover). */
  #paint(hover) {
    for (const b of this.root.querySelectorAll("[data-preset]")) {
      const t = this.today, d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + +b.dataset.preset);
      b.setAttribute("aria-pressed", String(!!this.start && d.getTime() === this.start.getTime()));
    }
    if (this.single) {
      const s = this.start?.getTime() ?? -1;
      for (const b of this.grid.children) b.setAttribute("aria-selected", +b.dataset.time === s);
      return;
    }
    const s = this.start.getTime();
    let e = this.end?.getTime() ?? null;
    let preview = false;
    if (this.pending && hover && hover.getTime() > s) { e = hover.getTime(); preview = true; }

    for (const b of this.grid.children) {
      const t = +b.dataset.time;
      const isStart = t === s;
      const isEnd = e !== null && t === e;
      const span = e !== null && e > s;
      b.setAttribute("aria-selected", isStart || (isEnd && !preview));
      b.toggleAttribute("data-range-start", isStart && span);
      b.toggleAttribute("data-range-end", isEnd && span);
      b.toggleAttribute("data-in-range", span && t > s && t < e);
      b.toggleAttribute("data-preview", preview);
    }
  }

  #onGridKey(e) {
    const btn = e.target.closest(".day");
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!btn || !(e.key in moves)) return;
    e.preventDefault();
    const cur = new Date(+btn.dataset.time);
    const next = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + moves[e.key]);
    if (next.getMonth() !== this.view.getMonth() || next.getFullYear() !== this.view.getFullYear()) {
      this.shiftMonth(next < this.view ? -1 : 1, next);
    } else {
      const target = this.grid.querySelector(`[data-time="${next.getTime()}"]`);
      for (const d of this.grid.children) d.tabIndex = -1;
      target.tabIndex = 0;
      target.focus();
    }
  }
}
