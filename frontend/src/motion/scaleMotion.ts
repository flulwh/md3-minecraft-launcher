import { play } from "@usefluid/motion";
import { createFlowSpring, type FlowSpring } from "../fluid/flowSpring";
import { animateSurface } from "../fluid/compositor";
import { motionAllows } from "../fluid/prefs";
import { scaleTokens } from "./scale";

const cards = ".instance-card,.market-card,.home-row,.instance-row,.fk-card--interactive";
const controls = `button,a[href],summary,[role=button],[role=option],.fk-check-row,.fk-switch-row,${cards}`;
const down = { w: 47, z: 0.89 };
const release = { w: 27, z: 0.66 };
type State = { spring: FlowSpring; stop?: () => void };

function hostFor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || target.closest("textarea,select,[contenteditable=true],input:not([type=checkbox])")) return null;
  let el = target.closest<HTMLElement>(controls);
  if (!el || el.closest(":disabled,[aria-disabled=true],.is-disabled,[inert],[data-no-motion]")) return null;
  // A stretched link covers the card, but its own box is transparent.
  if (el.matches(".instance-card__link,.instance-row__link")) el = el.closest<HTMLElement>(cards);
  if (el?.matches(".fk-switch-row")) el = el.querySelector<HTMLElement>(".switch");
  if (el?.matches(".fk-check-row")) el = el.querySelector<HTMLElement>(".gc");
  return el;
}

/** One driver per live target. Retargeting preserves velocity, including sub-frame taps. */
export function bindScaleMotion(): () => void {
  const root = document.documentElement;
  if (!motionAllows(root)) return () => undefined;
  root.dataset.fluSpring = "on";
  root.dataset.fluidMotion = "on";
  const amount = root.dataset.motion === "full" ? 1 : 0.72;
  const states = new Map<HTMLElement, State>();
  let hovered: HTMLElement | null = null;
  let pressed: HTMLElement | null = null;
  let input: number | string | null = null;
  const reset = (el: HTMLElement): void => {
    states.get(el)?.stop?.();
    states.delete(el);
    el.style.removeProperty("scale");
    el.style.removeProperty("translate");
    delete el.dataset.pressed;
  };
  const drive = (el: HTMLElement | null): void => {
    if (!el) return;
    if (!el.isConnected) return reset(el);
    const card = el.matches(cards);
    const held = el === pressed;
    const hover = card ? scaleTokens.hover : scaleTokens.controlHover;
    const press = card ? scaleTokens.press : el.matches(".fk-icon-btn,.tb__ghost,.gc")
      ? scaleTokens.iconPress : el.matches(".fk-chip,.fk-nav-item,.fk-tabs__tab")
        ? scaleTokens.chipPress : scaleTokens.controlPress;
    const state: State = states.get(el) ?? { spring: createFlowSpring(1, release) };
    states.set(el, state);
    const { spring } = state;
    spring.config = held ? down : release;
    spring.target = 1 + ((held ? press : el === hovered ? hover : 1) - 1) * amount;
    if (held && !el.hasAttribute("data-pressed")) {
      spring.velocity = Math.min(spring.velocity, (spring.target - 1) * 25);
    }
    el.toggleAttribute("data-pressed", held);
    if (state.stop) return;
    state.stop = play((dt) => {
      if (!el.isConnected || el.closest("[inert]")) {
        reset(el);
        return false;
      }
      const moving = spring.step(dt);
      const squash = Math.max(-0.012, Math.min(0.012, spring.velocity * 0.008));
      el.style.scale = `${spring.value - squash} ${spring.value + squash}`;
      el.style.translate = `0 ${(1 - spring.value) * (card ? 40 : 20)}px`;
      if (!moving) {
        delete state.stop;
        if (spring.target === 1) reset(el);
      }
      return moving;
    });
  };
  const hover = (next: HTMLElement | null): void => {
    if (next === hovered) return;
    const prev = hovered;
    hovered = next;
    if (prev !== pressed) drive(prev);
    if (next !== pressed) drive(next);
  };
  const lift = (id: string | number | null): void => {
    if (input !== id) return;
    const prev = pressed;
    pressed = null;
    input = null;
    drive(prev);
  };
  const push = (target: EventTarget | null, id: string | number): void => {
    const el = hostFor(target);
    if (!el) return;
    lift(input);
    input = id;
    pressed = el;
    drive(el);
  };
  const abort = new AbortController();
  const opts = { signal: abort.signal, capture: true, passive: true };
  window.addEventListener("pointerover", e => { if (e.pointerType !== "touch") hover(hostFor(e.target)); }, opts);
  window.addEventListener("pointerout", e => { if (e.pointerType !== "touch") hover(hostFor(e.relatedTarget)); }, opts);
  window.addEventListener("pointerdown", e => { if (e.button === 0 && (e.pointerType !== "touch" || e.isPrimary)) push(e.target, e.pointerId); }, opts);
  window.addEventListener("pointerup", e => lift(e.pointerId), opts);
  window.addEventListener("pointercancel", e => { hover(null); lift(e.pointerId); }, opts);
  window.addEventListener("keydown", e => {
    if (!e.repeat && !e.isComposing && !e.ctrlKey && !e.metaKey && (e.key === "Enter" || e.key === " ")) push(e.target, e.key);
  }, opts);
  window.addEventListener("keyup", e => lift(e.key), opts);
  window.addEventListener("focusout", () => { if (typeof input === "string") lift(input); }, opts);
  window.addEventListener("blur", () => { hover(null); lift(input); }, { signal: abort.signal });
  window.addEventListener("focusin", e => {
    if (!(e.target instanceof Element)) return;
    const field = e.target.closest<HTMLElement>(".fk-input,.fk-search,.market-search");
    if (field) animateSurface(field, { scale: "0.993" }, { scale: "1" }, "snap", 245);
  }, opts);
  window.addEventListener("click", e => {
    if (!(e.target instanceof Element)) return;
    const icon = e.target.closest("button:not(:disabled)")?.querySelector("svg,.material-symbols-rounded");
    if (icon && e.target.closest(".market-card__star,.instance-card__tools .fk-icon-btn,.fk-chip,.tb__ghost,.theme-option")) {
      animateSurface(icon, { scale: "0.76", rotate: "-9deg" }, { scale: "1", rotate: "0deg" }, "lift", 310);
    }
  }, opts);
  return () => {
    abort.abort();
    states.forEach((_, el) => reset(el));
    delete root.dataset.fluSpring;
    delete root.dataset.fluidMotion;
  };
}
