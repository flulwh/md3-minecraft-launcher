/*
 * holddelete.js — hold to delete, with cloth (see holddelete.css).
 *
 *   new HoldDelete(card, { onDelete: row => …, onUndo: row => … });
 *
 * Each row has a hold button (.hd-hold). Hold it and a sheer cloth is drawn
 * across the row from its right edge, pulled by its leading hem, as far as
 * you've held: the hold *is* the cloth. Let go early and it's drawn back off
 * the way it came. Hold to the end and the cloth lies over the row, gathers
 * it up (the row fading inside it) and is lifted away; the list closes up
 * after a few seconds, with an Undo in the row's place until then.
 *
 * The cloth is a ClothSheet (cloth-sheet.js): a small simulated sheet drawn
 * as the library's sheer knit, kept inside the row's rounded shape while it's
 * drawn over it. One canvas per card, one row at a time.
 *
 * Keyboard: hold Space or Enter on the button. Reduced motion: no cloth; the
 * row tints as the hold fills.
 */
import { ClothSheet } from "./cloth-sheet";

export class HoldDelete {
  static HOLD = 1.1;        // s of holding to delete
  static BACK = 0.45;       // s to draw an unfinished cloth back off
  static UNDO = 5000;       // ms the Undo stays

  /**
   * @param {HTMLElement} card the .hd-card
   * @param {{ onDelete?: (row: HTMLElement) => void, onUndo?: (row: HTMLElement) => void, onEmpty?: () => void }} [options]
   */
  constructor(card, { onDelete = () => {}, onUndo = () => {}, onEmpty = () => {} } = {}) {
    this.card = card;
    this.list = card.querySelector(".hd-list");
    this.onDelete = onDelete;
    this.onUndo = onUndo;
    this.onEmpty = onEmpty;
    this.originals = [...this.list.children].map(r => r.cloneNode(true));   // for restore()
    this.reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.active = null;            // { row, S, p, holding, phase }
    this.canvas = document.createElement("canvas");
    this.canvas.className = "hd-canvas";
    card.appendChild(this.canvas);
    this.cloth = this.reduce ? null : new ClothSheet(this.canvas);
    if (this.cloth && !this.cloth.ok) this.cloth = null;
    this.#size();
    new ResizeObserver(() => this.#size()).observe(card);
    this.#events();
  }

  #size() {
    const r = this.card.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    this.cloth?.resize(this.W, this.H);
    // resizing clears the canvas, and this runs after the frame's draw: draw
    // the cloth again now (where its row is now), or the frame shows none
    const A = this.active;
    if (A?.S) { this.#follow(A); this.#draw(A); }
  }

  // the row can move while its cloth is out (a row above it closing up, the
  // card resizing): carry the whole sheet, and the box it's kept in, with it
  // (measured by the row: its item is scaled down as it's taken)
  #follow(A) {
    const c = this.card.getBoundingClientRect(), rr = A.row.getBoundingClientRect();
    const dx = rr.left - c.left - A.at[0], dy = rr.top - c.top - A.at[1];
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    A.at[0] += dx; A.at[1] += dy;
    A.box.x += dx; A.box.y += dy;
    const S = A.S;
    if (!S) return;
    for (let k = 0; k < S.n; k++) {
      S.r[2 * k] += dx; S.r[2 * k + 1] += dy;
      for (const a of [S.p, S.q, S.pp]) { a[3 * k] += dx; a[3 * k + 1] += dy; }
    }
  }

  // over the row the cloth is kept inside the row's rounded shape; as it's
  // gathered up that shape grows outward (rather than vanishing in one frame,
  // which popped in whatever lay just outside it), and once it's lifted it's free
  #draw(A) {
    const b = A.box, g = A.grow ?? 0;
    const clip = A.phase === "carry" ? null : { x: b.x - g, y: b.y - g, w: b.w + 2 * g, h: b.h + 2 * g, r: b.r + g };
    this.cloth.draw({ alpha: A.alpha ?? 1, clip, round: b.r });
  }

  // ------------------------------------------------------------ hands

  #events() {
    const start = (btn, kbd) => {
      this.kbd = kbd;                                     // focus only follows a keyboard user
      const row = btn.closest(".hd-row");
      if (!row || row.hasAttribute("data-gone")) return;
      if (this.active && this.active.row !== row) {
        if (this.active.phase !== "cover") return;        // one at a time
        this.#drop();
      }
      if (!this.active) this.#begin(row, btn);
      const A = this.active;
      if (A.phase !== "cover") return;
      A.holding = true;
      btn.setAttribute("data-holding", "");
      this.#kick();
    };
    const stop = () => {
      const A = this.active;
      if (!A || !A.holding) return;
      A.holding = false;
      A.btn.removeAttribute("data-holding");
      this.#kick();
    };
    this.list.addEventListener("pointerdown", e => {
      const btn = e.target.closest(".hd-hold");
      if (!btn || e.button !== 0) return;
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      start(btn, false);
    });
    this.list.addEventListener("pointerup", stop);
    this.list.addEventListener("pointercancel", stop);
    this.list.addEventListener("lostpointercapture", stop);
    this.list.addEventListener("keydown", e => {
      const btn = e.target.closest(".hd-hold");
      if (!btn || (e.key !== " " && e.key !== "Enter")) return;
      e.preventDefault();
      if (!e.repeat) start(btn, true);
    });
    this.list.addEventListener("keyup", e => {
      if (e.target.closest(".hd-hold") && (e.key === " " || e.key === "Enter")) stop();
    });
    this.list.addEventListener("click", e => {
      const undo = e.target.closest(".hd-undo");
      if (undo) this.#undo(undo.closest(".hd-row"), e.detail === 0);   // detail 0: Enter / Space
    });
  }

  #begin(row, btn) {
    const c = this.card.getBoundingClientRect(), r = row.getBoundingClientRect();
    // the row's own rounded box (the cloth is kept inside it)
    const item = row.querySelector(".hd-item"), ir = item.getBoundingClientRect();
    const box = { x: ir.left - c.left, y: ir.top - c.top, w: ir.width, h: ir.height, r: parseFloat(getComputedStyle(item).borderTopLeftRadius) || 0 };
    this.active = { row, btn, item, box, at: [r.left - c.left, r.top - c.top], p: 0, holding: false, phase: "cover", S: this.cloth ? this.cloth.build(box, box.w + 8) : null, t: 0 };
    if (this.active.S) this.active.S.off = box.w + 8;   // it waits just off the row's right edge
    row.setAttribute("data-holding", "");
  }

  // forget an unfinished cloth (another row was pressed)
  #drop() {
    const A = this.active;
    A.row.removeAttribute("data-holding");
    A.row.style.removeProperty("--hold");
    A.btn.removeAttribute("data-holding");
    this.active = null;
    this.cloth?.clear();
  }

  // ------------------------------------------------------------ frame

  #kick() {
    if (this.raf) return;
    this.last = performance.now();
    const tick = now => {
      this.raf = 0;
      const dt = Math.min(1 / 30, (now - this.last) / 1000);
      this.last = now;
      if (this.#frame(dt)) this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  // returns whether to keep going
  #frame(dt) {
    const A = this.active;
    if (!A) return false;
    A.t += dt;
    this.#follow(A);
    const ease = t => t * t * (3 - 2 * t);
    if (A.phase === "cover") {
      A.p = Math.min(1, Math.max(0, A.p + (A.holding ? dt / HoldDelete.HOLD : -dt / HoldDelete.BACK)));
      A.row.style.setProperty("--hold", A.p.toFixed(3));
      // held to the end: the row starts going now, while the cloth still covers
      // all of it (from the gather, the shrinking cloth showed its ghost)
      if (A.p >= 1) { A.phase = "settle"; A.t = 0; A.holding = false; A.btn.removeAttribute("data-holding"); A.row.setAttribute("data-taking", ""); }
    }
    if (!A.S) return this.#plain(A);
    const S = A.S, { nx, ny } = S;
    const pins = [];
    if (A.phase === "cover" || A.phase === "settle") {
      // the hem being pulled: the leading (left) edge while you hold, the
      // trailing (right) edge while it's drawn back, so the cloth is always
      // pulled, never pushed
      const off = (1 - ease(A.p)) * S.off;
      const pulling = A.holding || A.phase === "settle";
      const col = pulling ? 0 : nx - 1;
      const lift = pulling && A.phase === "cover" ? 7 * (1 - A.p) + 2 : 0;
      for (let j = 0; j < ny; j++) {
        const k = j * nx + col;
        pins.push([k, S.r[2 * k] + off, S.r[2 * k + 1], lift, 0.6]);
      }
      if (A.phase === "settle") {
        // the hem has stopped but the cloth behind it is still sliding: lay the
        // whole sheet flat over the row, so it doesn't pile up against the hem
        // (a fold that the gather then lifted into a tube on the left)
        const w = 0.12 * ease(Math.min(1, A.t / 0.16));
        for (let k = 0; k < S.n; k++) if (k % nx) pins.push([k, S.r[2 * k], S.r[2 * k + 1], 0, w]);
      }
      if (A.phase === "settle" && A.t > 0.16) { A.phase = "gather"; A.t = 0; }
      if (A.phase === "cover" && A.p <= 0 && !A.holding) { this.#drop(); return false; }
    } else {
      // gathered up: the edges draw in to a point over the row and lift,
      // then the bundle is carried off and fades
      const b = A.box, gx = b.x + b.w * 0.5, gy = b.y + b.h / 2;
      const t1 = Math.min(1, A.phase === "gather" ? A.t / 0.42 : 1), e1 = ease(t1);
      // the grip on the edges comes in over the first part of the gather (all at
      // once, it jerked them, and the left edge, held a moment before, creased
      // first); the shape it's kept in grows ahead of the bunching cloth
      const ramp = A.phase === "gather" ? ease(Math.min(1, t1 * 1.6)) : 1;
      A.grow = 64 * ramp;
      let ax = gx, ay = gy, az = 10 + 30 * e1;
      if (A.phase === "carry") {
        const t2 = Math.min(1, A.t / 0.42), e2 = t2 * t2;
        ax += 90 * e2; ay -= 26 * e2; az += 120 * e2;
        A.alpha = 1 - ease(Math.min(1, t2 * 1.25));
        if (t2 >= 1) { this.#gone(A); return false; }
      }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        if (i && j && i < nx - 1 && j < ny - 1) continue;
        const k = j * nx + i;
        const rx = S.r[2 * k], ry = S.r[2 * k + 1];
        const w = i === 0 ? 0.6 + (0.35 - 0.6) * ramp : 0.35 * ramp;   // the left hem was held at 0.6
        pins.push([k, rx + (ax + (rx - gx) * 0.08 - rx) * e1, ry + (ay + (ry - gy) * 0.08 - ry) * e1, az * e1, w]);
      }
      if (A.phase === "gather" && t1 >= 1) { A.phase = "carry"; A.t = 0; }
    }
    this.cloth.step(dt, pins);
    // the sheet keeps the row's rounded corners as it's gathered up and lifted off
    this.#draw(A);
    return true;
  }

  // reduced motion / no WebGL: the row just tints as the hold fills
  #plain(A) {
    if (A.phase === "cover" && A.p <= 0 && !A.holding) { this.#drop(); return false; }
    if (A.phase !== "cover") { this.#gone(A); return false; }
    return true;
  }

  #gone(A) {
    const row = A.row;
    this.active = null;
    this.cloth?.clear();
    row.removeAttribute("data-holding");
    row.removeAttribute("data-taking");
    row.style.removeProperty("--hold");
    row.setAttribute("data-gone", "");
    if (this.kbd) row.querySelector(".hd-undo")?.focus({ preventScroll: true });
    else if (row.contains(document.activeElement)) document.activeElement.blur();
    this.onDelete(row);
    clearTimeout(row._hdT);
    row._hdT = setTimeout(() => this.#close(row), HoldDelete.UNDO);
  }

  // the Undo's time is up: the row closes and the list moves up
  #close(row) {
    row.style.height = row.offsetHeight + "px";
    void row.offsetHeight;
    row.setAttribute("data-closing", "");
    row.style.height = "0px";
    const done = e => {
      if (e.propertyName !== "height") return;
      row.removeEventListener("transitionend", done);
      row.remove();
      if (!this.list.children.length) { this.card.setAttribute("data-empty", ""); this.onEmpty(); }
    };
    row.addEventListener("transitionend", done);
  }

  /** Put the original rows back, one after another (each opens up and fades in). */
  restore() {
    this.card.removeAttribute("data-empty");
    for (const r of [...this.list.children]) { clearTimeout(r._hdT); r.remove(); }
    this.originals.forEach((tpl, i) => {
      const row = tpl.cloneNode(true);
      row.style.height = "0px";
      row.setAttribute("data-closing", "");
      this.list.appendChild(row);
      setTimeout(() => {
        row.removeAttribute("data-closing");
        row.style.height = "";
        row.setAttribute("data-back", "");
        setTimeout(() => row.removeAttribute("data-back"), 400);
      }, 30 + i * 70);
    });
  }

  #undo(row, kbd) {
    clearTimeout(row._hdT);
    row.removeAttribute("data-gone");
    row.setAttribute("data-back", "");
    setTimeout(() => row.removeAttribute("data-back"), 400);
    if (kbd) row.querySelector(".hd-hold")?.focus({ preventScroll: true });
    else document.activeElement?.blur();
    this.onUndo(row);
  }

  /** stop (the component is leaving the page): no frame, timer or GL context left running */
  destroy() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const r of this.list.children) clearTimeout(r._hdT);
    this.cloth?.gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
