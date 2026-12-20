// Types for badge-engine.js, made from its JSDoc by Fabric Kit's registry build.
/**
 * Count: set(el, n) rolls the number (old up and out, new up and in) and
 * springs the badge out at zero and back in from zero. 99+ past 99.
 * @param {HTMLElement} el the .badge-count
 * @param {number} n
 */
export function setCount(el: HTMLElement, n: number): void;
/**
 * A tag popping in (Reset brings them back, popping in), after `delay` ms.
 * @param {HTMLElement} t
 * @param {number} delay
 * @returns {Animation | undefined}
 */
export function popTag(t: HTMLElement, delay: number): Animation | undefined;
/**
 * Removing a tag shrinks it to nothing so its neighbours slide over to close
 * the gap. Focus moves to the next tag's remove button (or the previous one's).
 * Resolves when it has finished shrinking.
 * @param {HTMLElement} t
 * @returns {Promise<void>}
 */
export function removeTag(t: HTMLElement): Promise<void>;
