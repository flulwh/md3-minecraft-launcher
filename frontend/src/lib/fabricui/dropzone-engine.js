/*
 * dropzone-engine.js — the drop zone and its list of uploads (see dropzone.css).
 * From dropzone.js. Uses progress-engine.js for the bars, and cloth-drop.js for the fabric.
 *
 * Changes from dropzone.js, for React: the cloth's wrapper is used if the
 * markup already has it; the window's drop guards belong to each zone (so a
 * zone can come and go); sample() returns a function that undoes it; the
 * file icons live here; the rows' buttons and bars carry Fabric Kit's classes;
 * destroy() stops the uploads still running.
 *
 *   const zone = new Dropzone(frame, {
 *     multiple: true, accept: ".pdf",
 *     onFiles: files => list.add(files),
 *     handoff: 0,            // ms after the drop to hand the files over (0: at once)
 *   });
 *   const list = new UploadList(frame.querySelector(".up-list"), {
 *     maxSize: 20 * 2 ** 20,          // bytes
 *     accept: [".pdf"],               // optional
 *     single: false,                  // one file at a time (a new one replaces it)
 *     upload: (file, { onProgress, signal }) => Promise,   // your upload
 *     onChange: count => …,
 *   });
 *   zone.drop(files)                  // a drop from code (the cloth takes it as if dropped)
 *   zone.sample(chip, () => file)     // a chip that can be dragged in (or clicked / Enter)
 *
 * The drop area (.dz__prompt) opens the file picker on click, Enter or
 * Space. Files can be dropped anywhere on the frame. While they're dragged
 * over, the drop area is cloth that sags under the pointer; the drop lands
 * with a dip, a bounce and a ring (ClothDrop cushion/impact). Without WebGL
 * or with reduced motion, it just lightens.
 */
import { ClothDrop } from "./cloth-drop";
import { Progress } from "./progress-engine";

export class Dropzone {
  /**
   * @param {HTMLElement} frame  the .dz
   * @param {{ onFiles?: (files: File[]) => void, multiple?: boolean, accept?: string, handoff?: number, settle?: number }} [options]
   */
  constructor(frame, { onFiles, multiple = true, accept = "", handoff = 0, settle } = {}) {
    this.frame = frame;
    this.onFiles = onFiles;
    this.handoff = handoff;
    // a file dropped beside the zone shouldn't open in the tab
    addEventListener("dragover", e => e.preventDefault());
    addEventListener("drop", e => e.preventDefault());
    const prompt = this.prompt = frame.querySelector(".dz__prompt");
    prompt.setAttribute("tabindex", "0");
    prompt.setAttribute("role", "button");
    this.input = Object.assign(document.createElement("input"), { type: "file", multiple, accept, hidden: true });
    frame.append(this.input);

    // the cloth: the drop area is its body (the markup may already have its wrapper)
    let wrap = prompt.parentElement?.classList.contains("dz-wrap") ? prompt.parentElement : null;
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "dz-wrap";
      prompt.before(wrap);
      wrap.innerHTML = `<div class="cloth dz__cloth" aria-hidden="true"><canvas></canvas></div>`;
      wrap.append(prompt);
    }
    this.wrap = wrap;
    {
      const v = new ClothDrop({ root: wrap, body: prompt, inner: prompt, stage: wrap.querySelector(".dz__cloth"), canvas: wrap.querySelector("canvas"), tuck: 0 });
      if (v.gl && !v.reduce.matches) {
        this.veil = v;
        if (settle) v.cushionSettle = settle;
        wrap.setAttribute("data-fabric", "");
        v.prerender();
      }
    }

    this.depth = 0;

    // browse
    prompt.addEventListener("click", () => this.input.click());
    prompt.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.input.click(); }
    });
    this.input.addEventListener("change", () => {
      const files = [...this.input.files];
      this.input.value = "";
      if (files.length) this.drop(files);
    });

    // the pointer over the drop area: its icon lifts a little, ready
    prompt.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") prompt.setAttribute("data-hover", ""); });
    prompt.addEventListener("pointerleave", () => prompt.removeAttribute("data-hover"));

    // files dragged in from the desktop
    const files = e => [...(e.dataTransfer?.types || [])].includes("Files");
    frame.addEventListener("dragenter", e => {
      if (!files(e)) return;
      e.preventDefault();
      if (this.depth++ === 0) this.dragEnter(e.clientX, e.clientY);
    });
    frame.addEventListener("dragover", e => {
      if (!files(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      this.dragMove(e.clientX, e.clientY);
    });
    frame.addEventListener("dragleave", e => {
      if (!files(e)) return;
      if (--this.depth <= 0) { this.depth = 0; this.dragLeave(); }
    });
    frame.addEventListener("drop", e => {
      if (!files(e)) return;
      e.preventDefault();
      this.depth = 0;
      this.drop([...e.dataTransfer.files], this.#at(e.clientX, e.clientY));
    });
  }

  /** The zone is leaving: a hand-off still waiting doesn't happen. */
  destroy() { clearTimeout(this.handT); this.onFiles = undefined; }

  // ---------------------------------------------------------------- dragging (any source)

  /** Is a page point over the frame? */
  contains(x, y) {
    const r = this.frame.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  /** Something is being dragged in, at page point (x, y): the cloth starts to sag there. */
  dragEnter(x, y) {
    this.prompt.setAttribute("data-over", "");
    if (this.#open()) { const p = this.#at(x, y); this.veil.cushion(true, p.x, p.y); }
  }
  dragMove(x, y) {
    if (this.#open()) { const p = this.#at(x, y); this.veil.cushionTo(p.x, p.y); }
  }
  dragLeave() {
    this.prompt.removeAttribute("data-over");
    this.veil?.cushion(false);
  }

  /**
   * Files arrive (dropped, picked, or from code). `at` is in the drop area's px.
   * @param {File[]} files
   * @param {{ x: number, y: number }} [at]
   */
  drop(files, at) {
    this.prompt.removeAttribute("data-over");
    if (!this.#open()) { this.onFiles?.(files); return; }
    const r = this.prompt.getBoundingClientRect();
    at ??= { x: r.width / 2, y: r.height / 2 };
    this.veil.impact(at.x, at.y);
    // the files can wait for the dip, so the weight lands before anything moves away
    if (this.handoff) { clearTimeout(this.handT); this.handT = setTimeout(() => this.onFiles?.(files), this.handoff); }
    else this.onFiles?.(files);
  }
  /** The same, at a page point. */
  dropAt(files, x, y) { this.drop(files, this.#at(x, y)); }

  /** The cloth is there and the drop area is showing (not folded away). */
  #open() { return this.veil && this.prompt.offsetHeight > 8; }

  /** A page point, in the drop area's px (kept inside it). */
  #at(x, y) {
    const r = this.prompt.getBoundingClientRect();
    return { x: Math.min(r.width, Math.max(0, x - r.left)), y: Math.min(r.height, Math.max(0, y - r.top)) };
  }

  // ---------------------------------------------------------------- a sample file to drag in

  /**
   * Makes `chip` a file that can be dragged onto the zone (mouse or touch),
   * or clicked / Enter'd to drop it in. While dragged, a copy of the chip
   * follows the pointer on a spring, leaning with its speed; over the frame
   * the cloth sags under it; let go over it and it's taken in, anywhere
   * else and it springs back home. `make()` returns a fresh file each time.
   */
  sample(chip, make) {
    let dragged = false;
    const ac = new AbortController(), signal = ac.signal;
    chip.draggable = false;
    chip.addEventListener("dragstart", e => e.preventDefault(), { signal });      // never the browser's own drag
    chip.addEventListener("click", () => { if (dragged) { dragged = false; return; } this.drop([make()]); }, { signal });
    chip.addEventListener("pointerdown", e => {
      if (e.button !== 0 || chip._drag) return;
      e.stopPropagation();                         // a drag here isn't a carousel swipe
      e.preventDefault();                          // no text selection, no native drag
      const id = e.pointerId;
      const home = chip.getBoundingClientRect();
      const ox = e.clientX - home.left, oy = e.clientY - home.top, x0 = e.clientX, y0 = e.clientY;
      let ghost = null, over = false, raf = 0, last = 0;
      const g = { x: home.left, y: home.top, vx: 0, vy: 0, tx: home.left, ty: home.top };
      const spring = now => {
        const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000)); last = now;
        const w = 30, z = 0.78;
        for (const k of ["x", "y"]) {
          g["v" + k] += (-(w * w) * (g[k] - g["t" + k]) - 2 * z * w * g["v" + k]) * dt;
          g[k] += g["v" + k] * dt;
        }
        const tilt = Math.max(-9, Math.min(9, g.vx * 0.012));
        ghost.style.transform = `translate(${g.x.toFixed(1)}px, ${g.y.toFixed(1)}px) rotate(${tilt.toFixed(2)}deg) scale(1.04)`;
      };
      const follow = now => { spring(now); raf = requestAnimationFrame(follow); };

      // everything is heard on the window, for this pointer only: nothing can
      // leave the copy stranded if the chip stops getting events
      const move = ev => {
        if (ev.pointerId !== id) return;
        // the button's already up and we never heard it (let go outside the
        // window, or the release went elsewhere): end it here, where it is now
        if (ev.buttons === 0 && ev.pointerType === "mouse") return end(ev, false);
        if (!ghost) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
          dragged = true;
          ghost = chip.cloneNode(true);
          ghost.classList.add("chip--ghost");
          ghost.removeAttribute("id");
          ghost.setAttribute("aria-hidden", "true");
          document.body.append(ghost);
          chip.setAttribute("data-lifted", "");
          last = performance.now();
          raf = requestAnimationFrame(follow);
        }
        g.tx = ev.clientX - ox; g.ty = ev.clientY - oy;
        const inside = this.contains(ev.clientX, ev.clientY);
        if (inside && !over) { over = true; this.dragEnter(ev.clientX, ev.clientY); }
        else if (inside) this.dragMove(ev.clientX, ev.clientY);
        else if (over) { over = false; this.dragLeave(); }
      };
      const end = (ev, cancelled) => {
        if (ev && ev.pointerId !== undefined && ev.pointerId !== id) return;
        removeEventListener("pointermove", move, true);
        removeEventListener("pointerup", up, true);
        removeEventListener("pointercancel", cancel, true);
        removeEventListener("blur", cancel);
        document.removeEventListener("visibilitychange", hide);
        chip.removeEventListener("lostpointercapture", lost);
        try { if (chip.hasPointerCapture(id)) chip.releasePointerCapture(id); } catch {}
        chip._drag = null;
        // the click a drag ends with (if any) comes before any timer: after it, clicks count again
        setTimeout(() => { dragged = false; }, 0);
        if (!ghost) return;
        cancelAnimationFrame(raf);
        const g0 = ghost;
        const done = () => { g0.remove(); chip.removeAttribute("data-lifted"); };
        if (over && !cancelled) {
          // taken in: it sinks into the cloth where it was let go
          g0.style.transition = "transform 200ms cubic-bezier(0.5, 0, 0.75, 0), opacity 160ms ease-in";
          g0.style.transform += " scale(0.6)";
          g0.style.opacity = "0";
          setTimeout(done, 220);
          try { this.dropAt([make()], ev.clientX, ev.clientY); } catch (err) { console.error(err); }
        } else {
          if (over) this.dragLeave();
          // back home, on the same spring
          g.tx = home.left; g.ty = home.top;
          const t0 = performance.now();
          const back = now => {
            spring(now);
            if ((Math.hypot(g.x - g.tx, g.y - g.ty) < 0.5 && Math.hypot(g.vx, g.vy) < 5) || now - t0 > 900) return done();
            requestAnimationFrame(back);
          };
          last = performance.now();
          requestAnimationFrame(back);
        }
      };
      const up = ev => end(ev, false);
      const cancel = ev => end(ev, true);
      const hide = () => { if (document.hidden) end(null, true); };
      // capture lost without an up (the browser took the pointer): springs back
      const lost = ev => { if (chip._drag) end(ev, true); };
      chip._drag = true;
      // the pointer is the chip's until it's let go: the release is heard even
      // outside the window, so the copy can never be left following the cursor
      try { chip.setPointerCapture(id); } catch {}
      addEventListener("pointermove", move, true);
      addEventListener("pointerup", up, true);
      addEventListener("pointercancel", cancel, true);
      addEventListener("blur", cancel);
      document.addEventListener("visibilitychange", hide);
      chip.addEventListener("lostpointercapture", lost);
    }, { signal });
    return () => ac.abort();
  }
}

/* ------------------------------------------------------------------ list */
export class UploadList {
  // Hugeicons: file, image, pdf, zip, video, x, tick, refresh
  static ICONS = {"file": "<path d=\"M8 7L16 7\" /><path d=\"M8 11L12 11\" /><path d=\"M13 21.5V21C13 18.1716 13 16.7574 13.8787 15.8787C14.7574 15 16.1716 15 19 15H19.5M20 13.3431V10C20 6.22876 20 4.34315 18.8284 3.17157C17.6569 2 15.7712 2 12 2C8.22877 2 6.34315 2 5.17157 3.17157C4 4.34314 4 6.22876 4 10L4 14.5442C4 17.7892 4 19.4117 4.88607 20.5107C5.06508 20.7327 5.26731 20.9349 5.48933 21.1139C6.58831 22 8.21082 22 11.4558 22C12.1614 22 12.5141 22 12.8372 21.886C12.9044 21.8623 12.9702 21.835 13.0345 21.8043C13.3436 21.6564 13.593 21.407 14.0919 20.9081L18.8284 16.1716C19.4065 15.5935 19.6955 15.3045 19.8478 14.9369C20 14.5694 20 14.1606 20 13.3431Z\" />", "image": "<circle cx=\"7.5\" cy=\"7.5\" r=\"1.5\" /><path d=\"M2.5 12C2.5 7.52166 2.5 5.28249 3.89124 3.89124C5.28249 2.5 7.52166 2.5 12 2.5C16.4783 2.5 18.7175 2.5 20.1088 3.89124C21.5 5.28249 21.5 7.52166 21.5 12C21.5 16.4783 21.5 18.7175 20.1088 20.1088C18.7175 21.5 16.4783 21.5 12 21.5C7.52166 21.5 5.28249 21.5 3.89124 20.1088C2.5 18.7175 2.5 16.4783 2.5 12Z\" /><path d=\"M5 21C9.37246 15.775 14.2741 8.88406 21.4975 13.5424\" />", "pdf": "<path d=\"M20 13V10.6569C20 9.83935 20 9.4306 19.8478 9.06306C19.6955 8.69552 19.4065 8.40649 18.8284 7.82843L14.0919 3.09188C13.593 2.593 13.3436 2.34355 13.0345 2.19575C12.9702 2.165 12.9044 2.13772 12.8372 2.11401C12.5141 2 12.1614 2 11.4558 2C8.21082 2 6.58831 2 5.48933 2.88607C5.26731 3.06508 5.06508 3.26731 4.88607 3.48933C4 4.58831 4 6.21082 4 9.45584V13M13 2.5V3C13 5.82843 13 7.24264 13.8787 8.12132C14.7574 9 16.1716 9 19 9H19.5\" /><path d=\"M19.75 16H17.25C16.6977 16 16.25 16.4477 16.25 17V19M16.25 19V22M16.25 19H19.25M4.25 22V19.5M4.25 19.5V16H6C6.9665 16 7.75 16.7835 7.75 17.75C7.75 18.7165 6.9665 19.5 6 19.5H4.25ZM10.25 16H11.75C12.8546 16 13.75 16.8954 13.75 18V20C13.75 21.1046 12.8546 22 11.75 22H10.25V16Z\" />", "zip": "<path d=\"M4 22V9.45584C4 6.21082 4 4.58831 4.88607 3.48933C5.06508 3.26731 5.26731 3.06508 5.48933 2.88607C6.58831 2 8.21082 2 11.4558 2C12.1614 2 12.5141 2 12.8372 2.11401C12.9044 2.13772 12.9702 2.165 13.0345 2.19575C13.3436 2.34355 13.593 2.593 14.0919 3.09188L18.8284 7.82843C19.4065 8.40649 19.6955 8.69552 19.8478 9.06306C20 9.4306 20 9.83935 20 10.6569V14C20 17.7712 20 19.6569 18.8284 20.8284C17.8971 21.7598 16.5144 21.9508 14.0919 21.9899M13 2.5V3C13 5.82843 13 7.24264 13.8787 8.12132C14.7574 9 16.1716 9 19 9H19.5\" /><path d=\"M7.5 5.5H7M10 7.5H9.5M7.5 9.5H7M10 11.5226H9.5M7.5 13.5H7\" /><path d=\"M11 22.0001V19C11 17.8954 10.1046 17 9 17C7.89543 17 7 17.8954 7 19V22.0001H11Z\" />", "video": "<path d=\"M2 11C2 7.70017 2 6.05025 3.02513 5.02513C4.05025 4 5.70017 4 9 4H10C13.2998 4 14.9497 4 15.9749 5.02513C17 6.05025 17 7.70017 17 11V13C17 16.2998 17 17.9497 15.9749 18.9749C14.9497 20 13.2998 20 10 20H9C5.70017 20 4.05025 20 3.02513 18.9749C2 17.9497 2 16.2998 2 13V11Z\" /><path d=\"M17 8.90585L17.1259 8.80196C19.2417 7.05623 20.2996 6.18336 21.1498 6.60482C22 7.02628 22 8.42355 22 11.2181V12.7819C22 15.5765 22 16.9737 21.1498 17.3952C20.2996 17.8166 19.2417 16.9438 17.1259 15.198L17 15.0941\" /><circle cx=\"11.5\" cy=\"9.5\" r=\"1.5\" />", "x": "<path d=\"M18.9991 19L5 5.00098\" /><path d=\"M19 5L5.00092 18.999\" />", "tick": "<path d=\"M5 14L8.5 17.5L19 6.5\" />", "refresh": "<path d=\"M20.0092 2V5.13219C20.0092 5.42605 19.6418 5.55908 19.4537 5.33333C17.6226 3.2875 14.9617 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12\" />"};

  /**
   * @param {HTMLElement} list  the .up-list
   * @param {{ upload?: (file: any, o: { onProgress: (p: number) => void, signal: AbortSignal }) => Promise<unknown>, maxSize?: number, accept?: string[] | null, single?: boolean, onChange?: (count: number) => void }} [options]
   */
  constructor(list, { upload, maxSize = Infinity, accept = null, single = false, onChange } = {}) {
    Object.assign(this, { list, upload, maxSize, accept, single, onChange });
    this.live = new Set();   // uploads still running, stopped by destroy()
    this.timers = new Set(); // rows still to come (the stagger)
  }

  destroy() {
    this.destroyed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    for (const c of this.live) c.abort?.abort();
    this.live.clear();
  }

  get count() { return this.list.querySelectorAll(".up-row:not([data-leave])").length; }

  add(files) {
    files = [...files];
    if (this.single) { files = files.slice(0, 1); this.list.querySelectorAll(".up-row:not([data-leave])").forEach(r => this.#remove(r)); }
    files.forEach((f, i) => {   // a little stagger, like they're landing
      const t = setTimeout(() => { this.timers.delete(t); this.#row(f); }, i * 70);
      this.timers.add(t);
    });
  }

  clear() { this.list.querySelectorAll(".up-row").forEach(r => this.#remove(r)); }

  #row(file) {
    if (this.destroyed) return;
    const I = UploadList.ICONS, svg = (k, cls = "icon") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[k] || ""}</svg>`;
    const row = document.createElement("div");
    row.className = "up-row";
    row.setAttribute("data-enter", "");
    row.innerHTML = `
      <div class="up-item" data-state="uploading">
        <span class="up-icon">${svg(UploadList.kind(file.name))}</span>
        <div class="up-main">
          <div class="up-line"><span class="up-name"></span><span class="up-pct"></span></div>
          <div class="fui fui-progress progress" role="progressbar" data-value="0"></div>
          <span class="up-meta"></span>
        </div>
        <div class="up-actions">
          <span class="up-done" aria-live="polite">${svg("tick")}Uploaded</span>
          <button class="fui-btn fui-btn--ghost fui-btn--sm up-btn" type="button" data-retry hidden>${svg("refresh")}</button>
          <button class="fui-btn fui-btn--ghost fui-btn--sm up-btn" type="button" data-remove>${svg("x")}</button>
        </div>
      </div>`;
    const q = s => row.querySelector(s);
    q(".up-name").textContent = file.name;
    q(".progress").setAttribute("aria-label", `Uploading ${file.name}`);
    q("[data-retry]").setAttribute("aria-label", `Retry ${file.name}`);
    q("[data-remove]").setAttribute("aria-label", `Remove ${file.name}`);
    this.list.append(row);
    const bar = Progress.get(q(".progress"));
    void row.offsetWidth;
    row.removeAttribute("data-enter");
    this.onChange?.(this.count);

    const ctl = { row, file, bar, abort: /** @type {AbortController | null} */ (null) };
    this.live.add(ctl);
    q("[data-remove]").addEventListener("click", () => { ctl.abort?.abort(); this.live.delete(ctl); this.#remove(row); });
    q("[data-retry]").addEventListener("click", () => this.#send(ctl));

    // checked before anything is sent
    const ext = (file.name.match(/\.\w+$/) || [""])[0].toLowerCase();
    if (this.accept && !this.accept.includes(ext)) return this.#fail(ctl, `Only ${this.accept.map(a => a.slice(1).toUpperCase()).join(", ")} files`, false);
    if (file.size > this.maxSize) return this.#fail(ctl, `Too large: ${UploadList.size(file.size)} (max ${UploadList.size(this.maxSize)})`, false);
    this.#send(ctl);
  }

  async #send(ctl) {
    if (this.destroyed) return;
    const { row, file, bar } = ctl, q = s => row.querySelector(s);
    const item = q(".up-item");
    item.dataset.state = "uploading";
    q(".progress").removeAttribute("data-state");
    q("[data-retry]").hidden = true;
    bar.set(0, { instant: true });
    q(".up-pct").textContent = "0%";
    q(".up-meta").textContent = `0 of ${UploadList.size(file.size)}`;
    ctl.abort = new AbortController();
    try {
      await this.upload(file, {
        signal: ctl.abort.signal,
        onProgress: p => {
          bar.set(p * 100);
          q(".up-pct").textContent = Math.round(p * 100) + "%";
          q(".up-meta").textContent = `${UploadList.size(file.size * p)} of ${UploadList.size(file.size)}`;
        },
      });
      bar.set(100);
      setTimeout(() => {
        if (!row.isConnected) return;
        item.dataset.state = "done";
        this.#swap(q(".up-done"));
        q(".up-meta").textContent = UploadList.size(file.size);
        q("[data-remove]").setAttribute("aria-label", `Remove ${file.name}`);
      }, 320);   // lets the bar finish filling first
    } catch {
      if (ctl.abort.signal.aborted) return;
      this.#fail(ctl, "Upload failed, try again", true);
    }
  }

  #fail(ctl, why, retryable) {
    const q = s => ctl.row.querySelector(s);
    q(".up-item").dataset.state = "error";
    q(".up-meta").textContent = why;
    this.#swap(q(".up-meta"));
    q("[data-retry]").hidden = !retryable;
  }

  #swap(el) { el.classList.remove("up-swap"); void el.offsetWidth; el.classList.add("up-swap"); }

  #remove(row) {
    if (row.hasAttribute("data-leave")) return;
    row.setAttribute("data-leave", "");
    row.querySelectorAll("button").forEach(b => (b.tabIndex = -1));
    this.onChange?.(this.count);
    const done = () => row.remove();
    row.addEventListener("transitionend", e => { if (e.target === row && e.propertyName === "grid-template-rows") done(); });
    setTimeout(done, 400);
  }

  static kind(name) {
    const ext = (name.match(/\.(\w+)$/) || ["", ""])[1].toLowerCase();
    if (["png", "jpg", "jpeg", "gif", "webp", "svg", "heic"].includes(ext)) return "image";
    if (ext === "pdf") return "pdf";
    if (["zip", "rar", "7z"].includes(ext)) return "zip";
    if (["mov", "mp4", "webm", "avi"].includes(ext)) return "video";
    return "file";
  }

  static size(b) {
    if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
    const mb = b / 2 ** 20;
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  }
}
