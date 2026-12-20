// Types for tooltip-engine.js, made from its JSDoc by Fabric Kit's registry build.
/**
 * Tooltips: one shared tooltip element for everything marked [data-tip].
 *   data-tip    the text
 *   data-keys   an optional shortcut ("⌘ B"), shown dimmed after the text
 *   data-side   "top" (default) or "bottom"; flips if there isn't room
 *   data-copy   a copy button: clicking says "Copied" in place for a moment
 * The triggers carry their own aria-label, so the tooltip is visual only.
 */
export class Tooltips {
    /**
     * Add the tooltip element to `scope` (or use the one there) and wire up its triggers.
     * @param {HTMLElement} scope
     * @param {{ delay?: number, skip?: number, gap?: number }} [options]
     */
    static attach(scope: HTMLElement, options?: {
        delay?: number;
        skip?: number;
        gap?: number;
    }): Tooltips;
    /**
     * @param {HTMLElement} scope  the area: the tooltip is placed (and kept) inside it
     * @param {HTMLElement} tip    the .tip element
     * @param {{ delay?: number, skip?: number, gap?: number }} [options]
     */
    constructor(scope: HTMLElement, tip: HTMLElement, { delay, skip, gap }?: {
        delay?: number;
        skip?: number;
        gap?: number;
    });
    current: HTMLElement;
    /** @type {HTMLElement | null} */
    pending: HTMLElement | null;
    lastHide: number;
    ac: AbortController;
    bound: WeakSet<object>;
    mo: MutationObserver;
    /** Warm: a tooltip is up, or was a moment ago. Neighbours then show at once. */
    get warm(): boolean;
    openT: NodeJS.Timeout;
    /**
     * @param {HTMLElement} el
     * @param {string} [content]
     */
    show(el: HTMLElement, content?: string): void;
    hide(now?: boolean): void;
    copyT: NodeJS.Timeout;
    destroy(): void;
    #private;
}
