/*
 * Badge: the count's roll and spring, and a tag's pop in and close up.
 * From the original Badge page's script (badge.html); numbers unchanged.
 */

const reduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Count: set(el, n) rolls the number (old up and out, new up and in) and
 * springs the badge out at zero and back in from zero. 99+ past 99.
 * @param {HTMLElement} el the .badge-count
 * @param {number} n
 */
export function setCount(el, n) {
  const shown = n > 99 ? "99+" : String(n);
  const cur = el.querySelector("span:not([data-leave])");
  const wasEmpty = el.hasAttribute("data-empty");
  el.toggleAttribute("data-empty", n === 0);
  el.dataset.n = String(n);
  if (n === 0 || (cur && cur.textContent === shown)) return;
  if (wasEmpty) { el.innerHTML = `<span>${shown}</span>`; return; } // back from zero: it springs in with its new number, no roll
  const next = document.createElement("span");
  next.textContent = shown;
  next.setAttribute("data-enter", "");
  el.append(next);
  void next.offsetWidth;                                // start below
  next.removeAttribute("data-enter");
  if (cur) {
    cur.setAttribute("data-leave", "");
    setTimeout(() => cur.remove(), 280);
  }
}

/**
 * A tag popping in (Reset brings them back, popping in), after `delay` ms.
 * @param {HTMLElement} t
 * @param {number} delay
 * @returns {Animation | undefined}
 */
export function popTag(t, delay) {
  if (!delay || reduce()) return;
  return t.animate([{ transform: "scale(0.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 320, easing: "cubic-bezier(0.3, 1.5, 0.5, 1)", fill: "backwards", delay });
}

/**
 * Removing a tag shrinks it to nothing so its neighbours slide over to close
 * the gap. Focus moves to the next tag's remove button (or the previous one's).
 * Resolves when it has finished shrinking.
 * @param {HTMLElement} t
 * @returns {Promise<void>}
 */
export function removeTag(t) {
  const next = /** @type {HTMLElement | null} */ (t.nextElementSibling?.querySelector("button") || t.previousElementSibling?.querySelector("button") || null);
  const hadFocus = !!document.activeElement && t.contains(document.activeElement);
  if (reduce()) { if (hadFocus) next?.focus(); return Promise.resolve(); }
  const w = t.offsetWidth;
  t.style.pointerEvents = "none";
  // shrink to nothing (and take its gap with it) so the rest slide over
  const done = t.animate([
    { width: w + "px", marginRight: "0px", opacity: 1, transform: "scale(1)" },
    { width: "0px", marginRight: "-6px", paddingLeft: "0px", paddingRight: "0px", opacity: 0, transform: "scale(0.85)" },
  ], { duration: 240, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" }).finished.then(() => {});
  if (hadFocus) next?.focus();
  return done;
}
