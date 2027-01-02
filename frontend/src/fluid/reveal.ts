import { animateSurface, hasExited } from "./compositor";
import { motionAllows, popStyle } from "./prefs";
import { clearGhosts, collapse, expand, fadeOut, inFlow, isGhost, isStack, LayoutSnapshot, resize, toggleDetails } from "./presence";

/**
 * Central motion for anything Solid inserts or removes after mount: tab panels,
 * disclosures, Show/Switch branches, list items, lazy content and load states.
 * Overlays and route changes keep their own single animation.
 */

const SCOPE = "[data-motion-page], .fk-dialog, .dusk-pop, .account-profile-panel, .fk-command__list, .dusk-hero__actions, .dusk-side, .update-banner";
const OWNED = ".keep-alive-page, .fk-modal-layer, .fk-command-layer, .fk-menu, .fk-select__panel, .account-profile-panel, .dusk-pop, .fk-toaster, .fk-toast, .memory-banner, [data-motion-owned]";
const LISTS = ".version-list--virtual, .dl-list__scroll, [data-virtual-list]";
const SKIP = [
  "svg", "img", "canvas", "video", "option", "input", "textarea", "select", "script", "style", "br",
  ".sr-only", ".log-console", ".system-log__console",
  ".fk-progress", ".fk-btn__icon", ".fk-btn__label",
  ".official-chip", ".dusk-news__copy", ".pz-preview", ".pz-scene", "[data-no-reveal]",
].join(",");
/** Loaders carry their own looping animation, so they only fade. */
const LOADER = ".fk-skeleton, .fk-skeleton-stack, .fk-spinner, .fk-btn__spinner";
const SKIP_INSIDE = ".log-console, .system-log__console, .fk-progress, .fk-slider, .pz-preview, .dusk-backdrop, .official-more__fold, .d-fold, [data-no-reveal], [inert]";
const NO_EXIT = `${SKIP}, ${OWNED}, ${LOADER}, ${LISTS}, [aria-busy=true], .dusk-news__slide, .dusk-activity__blank, strong, b, em, small, code, [data-leaving], [data-closing], [inert]`;
const SWITCHER = "[role=tab], .settings-nav__item, .market-rail__item, .fk-segmented__option, .fk-chip, .versions-row, .view-toggle button, [role=radio]";
const SWITCH_BAR = "[role=tablist], .fk-tabs, .settings-nav, .market-rail, .fk-segmented, .page-toolbar, .versions-list, .studio-tabs, .detail-tabs, .pz-tabs, .dl-controls, .market-filter-panel";
const DISCLOSURE = "[aria-expanded]:not([aria-haspopup]):not([role=combobox]), .feature-deck__more, [data-disclosure]";
const PAGE_ROOT = ".page, .fabric-page, .dusk-home, [data-motion-page]";

const MAX_PER_GROUP = 8;
const MAX_PER_BATCH = 16;
const ENTER_MS = 260;

const signature = (el: Element): string => `${el.tagName}.${el.getAttribute("class") ?? ""}`;
const elements = (list: NodeList): HTMLElement[] => [...list].filter((n): n is HTMLElement => n instanceof HTMLElement && !isGhost(n));
const sameContent = (a: Element, b: Element): boolean => signature(a) === signature(b) && a.textContent === b.textContent;

function isTyping(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && /^(text|search|url|password|number|email)$/.test(el.type));
}

function entering(el: Element | null): boolean {
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (node.getAnimations?.().some((a) => a.playState === "running" && !("animationName" in a) && !("transitionProperty" in a))) return true;
  }
  return false;
}

function restOpacity(style: CSSStyleDeclaration): number {
  const rest = Number.parseFloat(style.opacity);
  return Number.isFinite(rest) ? rest : 1;
}

function fade(el: Element, from = 0, ms = 200): void {
  const style = getComputedStyle(el);
  if (style.display === "none") return;
  const to = restOpacity(style);
  if (to > 0) animateSurface(el, { opacity: to * from }, { opacity: to }, "glide", ms);
}

/** Pages may give the first children their own one-shot entrance. */
function childOwnsEntrance(el: HTMLElement): boolean {
  const child = el.firstElementChild;
  return Boolean(child?.getAnimations?.().some((a) => {
    if (a.playState !== "running" || "transitionProperty" in a) return false;
    const effect = a.effect as KeyframeEffect | null;
    return effect?.getTiming().iterations !== Infinity && effect?.getKeyframes().some((f) => f.opacity !== undefined);
  }));
}

function enter(el: HTMLElement, quiet: boolean, delay = 0): void {
  if (entering(el)) return;
  const style = getComputedStyle(el);
  if (style.display === "contents") {
    [...el.children].slice(0, MAX_PER_GROUP).forEach((child) => { if (child instanceof HTMLElement) enter(child, quiet, delay); });
    return;
  }
  if (style.display === "none") return;
  const to = restOpacity(style);
  if (to === 0) return;
  if ((style.animationName || "none") !== "none") {
    // A one-shot CSS entrance already covers this element; loops still need a fade.
    if (style.animationIterationCount?.includes("infinite")) animateSurface(el, { opacity: 0 }, { opacity: to }, "glide", 200, delay);
    return;
  }
  if (quiet) {
    animateSurface(el, { opacity: to * 0.4 }, { opacity: to }, "glide", 200);
    return;
  }
  if (childOwnsEntrance(el)) return;
  const mode = popStyle();
  const movable = mode !== "fade" && style.display !== "inline" && (style.translate === "none" || !style.translate) && (style.scale === "none" || !style.scale);
  if (!movable) {
    animateSurface(el, { opacity: 0 }, { opacity: to }, "glide", ENTER_MS, delay);
    return;
  }
  const prop = mode === "pop" ? "scale" : "translate";
  animateSurface(el, { opacity: 0, [prop]: mode === "pop" ? "0.98" : "0 5px" }, { opacity: to, [prop]: mode === "pop" ? "1" : "0 0" }, "glide", ENTER_MS, delay);
}

interface Group { added: HTMLElement[]; removed: HTMLElement[]; next: Map<HTMLElement, Node | null> }

export function bindReveal(): () => void {
  if (typeof MutationObserver === "undefined" || !Element.prototype.animate) return () => undefined;

  const seen = new WeakSet<Element>();
  const layout = new LayoutSnapshot();
  const listFaded = new WeakMap<Element, number>();
  const pendingImages = new WeakMap<HTMLImageElement, number>();
  const toastTops = new WeakMap<Element, number>();
  let lastInput = -Infinity;
  let lastClick = -Infinity;
  let lastScroll = -Infinity;
  let switcher: HTMLElement | null = null;
  let switchedAt = -Infinity;
  let disclosure: HTMLElement | null = null;
  let revealed = 0;

  const onInput = (): void => { lastInput = performance.now(); };
  const onScroll = (event: Event): void => {
    // Filtering resets scrollTop in the same tick; that is not the user scrolling.
    if (performance.now() - lastClick < 120 || performance.now() - lastInput < 120) return;
    if (event.target instanceof Element && event.target.matches(LISTS)) lastScroll = performance.now();
  };

  const capture = (target: Element): void => {
    const roots: Element[] = [];
    const near = target.closest("section, article, li, [role=listitem], .fk-card, form");
    if (near) roots.push(near);
    const scope = target.closest(SCOPE);
    if (scope) roots.push(scope);
    const page = document.querySelector(".keep-alive-page[data-page-active] > [data-motion-page]");
    if (page && page !== scope) roots.push(page);
    if (roots.length) layout.capture(roots);
  };

  const onClick = (event: Event): void => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || !motionAllows()) return;
    lastClick = performance.now();
    disclosure = target.closest<HTMLElement>(DISCLOSURE);
    capture(target);

    const control = target.closest<HTMLElement>(SWITCHER);
    if (control && control.closest(SCOPE) && !control.matches("[aria-selected=true], [aria-current=true], [aria-current=page], [aria-pressed=true]")) {
      switcher = control;
      switchedAt = lastClick;
      const mark = revealed;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (switcher !== control) return;
        switcher = null;
        if (revealed !== mark || !control.isConnected) return;
        // Market switches only refresh the results; search and filters stay still.
        const market = control.closest(".page--market");
        if (market) {
          const results = market.querySelector(".market-results");
          if (results instanceof HTMLElement && !entering(results) && !childOwnsEntrance(results)) enter(results, true);
          return;
        }
        // The panel reused its nodes, so fade the content that follows the bar.
        let bar = control.closest(SWITCH_BAR) ?? control.parentElement;
        const minor = (el: Element | null | undefined): boolean => !el || el.matches(".fk-search, .fk-field, .fk-input, button, input");
        for (let i = 0; bar && i < 3 && minor(bar.nextElementSibling) && bar.parentElement && !bar.parentElement.matches(PAGE_ROOT); i++) bar = bar.parentElement;
        const next = minor(bar?.nextElementSibling) ? null : bar?.nextElementSibling;
        if (next instanceof HTMLElement && !next.matches(`${PAGE_ROOT}, [data-no-reveal]`) && !entering(next)) enter(next, true);
      }));
    }
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" && event.key !== "Enter" && event.key !== "Delete") return;
    if (!(event.target instanceof Element) || !motionAllows()) return;
    lastClick = performance.now();
    disclosure = null;
    capture(event.target);
  };

  /** Following siblings glide from where they were before the change. */
  const glide = (parent: HTMLElement): void => {
    if (popStyle() === "fade") return;
    const moves: Array<[HTMLElement, number, number]> = [];
    for (const child of parent.children) {
      if (moves.length >= 24) break;
      if (!(child instanceof HTMLElement) || isGhost(child)) continue;
      const old = layout.get(child);
      if (!old) continue;
      const now = child.getBoundingClientRect();
      const dx = old.left - now.left, dy = old.top - now.top;
      if ((Math.abs(dx) > 1 || Math.abs(dy) > 1) && Math.abs(dy) < 600 && now.bottom > 0 && now.top < innerHeight) moves.push([child, dx, dy]);
    }
    for (const [el, dx, dy] of moves) animateSurface(el, { translate: `${dx}px ${dy}px` }, { translate: "0 0" }, "glide", 300);
  };

  const nearDisclosure = (parent: HTMLElement): boolean => {
    if (!disclosure || performance.now() - lastClick > 600) return false;
    let host: HTMLElement | null = disclosure.parentElement;
    for (let i = 0; host && i < 3 && !host.matches(PAGE_ROOT); i++, host = host.parentElement) {
      if (host.contains(parent)) return true;
    }
    return disclosure.parentElement === parent;
  };

  const exit = (parent: HTMLElement, group: Group, added: HTMLElement[]): void => {
    const all = group.removed.filter((el) => !el.isConnected);
    const gone = all.filter((el) => !el.matches(NO_EXIT) && !hasExited(el));
    if (!gone.length && !added.length && all.some((el) => hasExited(el) || el.hasAttribute("data-leaving"))) glide(parent);
    if (!gone.length || gone.length > 4) return;
    const first = gone[0]!;
    const rect = layout.get(first);
    if (gone.length === 1 && !added.length && rect && rect.height >= 16 && !first.matches("button") && isStack(parent)) {
      const wide = rect.width >= parent.clientWidth * 0.6;
      if (wide && (nearDisclosure(parent) || (rect.height >= 28 && !first.matches("li, [role=listitem], [class*=row], [class*=card], [class*=item]")))) {
        if (collapse(first, parent, group.next.get(first) ?? null, rect.height)) return;
      }
    }
    if (nearDisclosure(parent) && !added.length) {
      const before = layout.get(parent);
      if (before && !parent.matches(PAGE_ROOT) && resize(parent, before.height)) return;
    }
    for (const el of gone.slice(0, added.length ? 2 : 4)) {
      const box = layout.get(el);
      if (box) fadeOut(el, parent, box);
    }
    if (!added.length) glide(parent);
  };

  const watchImages = (root: Element): void => {
    const images = root instanceof HTMLImageElement ? [root] : [...root.querySelectorAll("img")].slice(0, 24);
    const now = performance.now();
    for (const img of images) if (!img.complete) pendingImages.set(img, now);
  };
  const onLoad = (event: Event): void => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const since = pendingImages.get(img);
    if (since === undefined) return;
    pendingImages.delete(img);
    // Cached images arrive with their container and share its entrance.
    if (performance.now() - since < 80 || !motionAllows() || img.closest(SKIP_INSIDE)) return;
    fade(img, 0, 240);
  };

  const handleList = (list: HTMLElement, parent: HTMLElement, group: Group, userDriven: boolean, typing: boolean): void => {
    const now = performance.now();
    const rows = group.added.filter((el) => el.isConnected && el.getAttribute("aria-hidden") !== "true");
    const gone = group.removed.filter((el) => !el.isConnected && el.getAttribute("aria-hidden") !== "true");
    if (!rows.length && !gone.length) return;
    if (entering(list) || now - lastScroll < 300) return;
    const initial = !gone.length && rows.length > 1 && rows.length >= parent.childElementCount - 1;
    const filtered = userDriven || typing;
    if (!initial && !filtered) {
      // Background updates rebuild rows; only a genuinely new row is worth motion.
      if (rows.length === 1 && !gone.length) { fade(rows[0]!, 0, 220); revealed++; }
      return;
    }
    revealed++;
    if (!initial && rows.length <= 2 && gone.length <= 2 && !typing) {
      rows.forEach((el) => fade(el, 0, 220));
      if (!rows.length) glide(parent);
      return;
    }
    if (now - (listFaded.get(list) ?? -1000) < 250) return;
    listFaded.set(list, now);
    fade(list, initial ? 0 : 0.35, initial ? ENTER_MS : 220);
  };

  const handleToasts = (host: HTMLElement, group: Group): void => {
    const cards = [...host.children].filter((el): el is HTMLElement => el instanceof HTMLElement);
    for (const card of cards) {
      const top = card.getBoundingClientRect().top;
      const old = toastTops.get(card);
      toastTops.set(card, top);
      if (old !== undefined && Math.abs(old - top) > 1 && popStyle() !== "fade" && (group.added.length || group.removed.length)) {
        animateSurface(card, { translate: `0 ${old - top}px` }, { translate: "0 0" }, "glide", 280);
      }
    }
  };

  const observer = new MutationObserver((records) => {
    if (!motionAllows() || document.hidden) return;
    const groups = new Map<HTMLElement, Group>();
    for (const record of records) {
      const parent = record.target;
      if (!(parent instanceof HTMLElement)) continue;
      if (record.type === "attributes") {
        if (record.oldValue !== null && !parent.hidden && parent.closest(SCOPE) && !parent.closest(SKIP_INSIDE) && !entering(parent.parentElement)) enter(parent, false);
        continue;
      }
      const added = elements(record.addedNodes);
      const removed = elements(record.removedNodes);
      if (!added.length && !removed.length) continue;
      let group = groups.get(parent);
      if (!group) groups.set(parent, (group = { added: [], removed: [], next: new Map() }));
      group.added.push(...added);
      for (const el of removed) { group.removed.push(el); group.next.set(el, record.nextSibling); }
    }

    const now = performance.now();
    const typing = isTyping() && now - lastInput < 1500;
    // Tabs backed by the URL can commit late, after the router transition settles.
    const switching = now - switchedAt < 2000 && switchedAt === lastClick;
    const userDriven = switching || now - lastClick < 800;
    const recent = now - lastClick < 2500;
    let budget = MAX_PER_BATCH;

    for (const [parent, group] of groups) {
      if (!parent.isConnected) continue;
      if (parent.classList.contains("fk-main")) { group.added.forEach(watchImages); continue; }
      if (parent.classList.contains("fk-toaster")) { handleToasts(parent, group); continue; }
      if (!parent.closest(SCOPE) || parent.closest(SKIP_INSIDE)) continue;
      group.added.forEach(watchImages);

      const list = parent.closest<HTMLElement>(LISTS);
      if (list) {
        if (parent === list || parent.parentElement === list && list.matches(".version-list--virtual")) handleList(list, parent, group, userDriven, typing);
        else if (userDriven && group.added.length && !entering(parent)) group.added.slice(0, 2).forEach((el) => { if (!el.matches(SKIP)) fade(el); });
        continue;
      }

      const page = parent.matches("[data-motion-page]");
      const items = group.added.filter((el) => el.isConnected && el.parentElement === parent && !el.matches(SKIP) && !el.matches(OWNED));
      const gone = group.removed.filter((el) => !el.isConnected);

      if (parent.closest("button")) {
        // Inside controls only small state swaps (badges, spinners, counters) fade.
        if (!entering(parent)) items.slice(0, 2).forEach((el) => fade(el, gone.length ? 0.3 : 0, 180));
        continue;
      }

      if (!page && gone.length && recent && !typing && !entering(parent)) {
        const replaced = items.length > 0 && gone.every((el) => items.some((item) => sameContent(el, item)));
        if (!replaced) {
          if (items.length) clearGhosts(parent);
          if (!switching || !items.length) exit(parent, group, items);
          else gone.slice(0, 1).forEach((el) => {
            const box = el.matches(NO_EXIT) || hasExited(el) ? undefined : layout.get(el);
            if (box) fadeOut(el, parent, box);
          });
        }
      }
      if (switcher && gone.length) revealed++;
      if (!items.length || budget <= 0) continue;
      if (entering(parent)) { revealed++; if (page) items.forEach((el) => seen.add(el)); continue; }
      revealed++;

      // Same shape swapped in place: a refetch or a re-keyed row. Stay still unless the user caused it.
      const shapes = new Set(gone.map(signature));
      const refreshed = !userDriven && gone.length > 0 && items.every((el) => shapes.has(signature(el)));
      if (refreshed && !typing) continue;
      if (!switching && gone.length && items.every((item) => gone.some((el) => sameContent(el, item)))) continue;

      if (page) {
        const el = items[0]!;
        const again = seen.has(el);
        seen.add(el);
        enter(el, again);
        budget--;
        continue;
      }
      if (typing) {
        if (items.length === 1 && !gone.length) enter(items[0]!, true);
        else enter(parent, true);
        budget--;
        continue;
      }

      if (userDriven && !gone.length && !switching) {
        const only = items.length === 1 ? items[0]! : null;
        const disclosed = nearDisclosure(parent);
        if (only && !only.matches(`button, ${LOADER}`) && isStack(parent) && inFlow(getComputedStyle(only))) {
          const box = only.getBoundingClientRect();
          const wide = box.height >= 16 && box.width >= parent.clientWidth * 0.6;
          const rowLike = only.matches("li, [role=listitem], [class*=row], [class*=card], [class*=item]");
          if (wide && (disclosed || (box.height >= 28 && !rowLike)) && expand(only, parent)) { budget--; continue; }
        }
        if (disclosed && !parent.matches(PAGE_ROOT)) {
          const before = layout.get(parent);
          if (before && resize(parent, before.height)) {
            items.slice(0, 12).forEach((el) => fade(el, 0, 260));
            budget -= 2;
            continue;
          }
        }
        if (items.length <= 3) glide(parent);
      }

      if (items.length > MAX_PER_GROUP) {
        if (parent.matches(PAGE_ROOT)) items.slice(0, MAX_PER_GROUP).forEach((el, i) => enter(el, false, i * 18));
        else enter(parent, gone.length > 0);
        budget -= 2;
        continue;
      }
      items.forEach((el, i) => {
        if (el.matches(LOADER)) fade(el, 0, 220);
        else enter(el, false, Math.min(i, 6) * 18);
      });
      budget -= items.length;
    }
  });

  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"], attributeOldValue: true });

  const onSummary = (event: MouseEvent): void => {
    if (event.defaultPrevented || !motionAllows() || !(event.target instanceof Element)) return;
    const summary = event.target.closest("summary");
    const details = summary?.parentElement;
    if (!(details instanceof HTMLDetailsElement) || event.target.closest("a, button, input, select, textarea")) return;
    if (toggleDetails(details)) event.preventDefault();
  };
  const onToggle = (event: Event): void => {
    const el = event.target;
    if (!(el instanceof HTMLDetailsElement) || !el.open || !motionAllows()) return;
    for (const child of el.children) if (child instanceof HTMLElement && child.tagName !== "SUMMARY") enter(child, false);
  };

  document.addEventListener("click", onClick, true);
  document.addEventListener("click", onSummary);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("input", onInput, true);
  document.addEventListener("toggle", onToggle, true);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  document.addEventListener("load", onLoad, true);
  return () => {
    observer.disconnect();
    clearGhosts();
    layout.clear();
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("click", onSummary);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("input", onInput, true);
    document.removeEventListener("toggle", onToggle, true);
    document.removeEventListener("scroll", onScroll, true);
    document.removeEventListener("load", onLoad, true);
  };
}
