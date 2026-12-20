// Types for dropdown-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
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
    constructor(root: HTMLElement, { items, onSelect }: {
        items: any[];
        onSelect?: (item: any) => void;
    });
    root: HTMLElement;
    onSelect: (item: any) => void;
    ids: string;
    ac: AbortController;
    trigger: Element;
    sub: Element;
    inner: Element;
    main: {
        menu: any;
        items: any[];
        active: number;
    };
    subLevel: any;
    grace: {
        tri: any[][];
        until: number;
    };
    get isOpen(): boolean;
    open({ focusFirst, focusLast }?: {
        focusFirst?: boolean;
        focusLast?: boolean;
    }): void;
    close({ focus }?: {
        focus?: boolean;
    }): void;
    toggle(): void;
    lastHover: {
        i: any;
        pt: any[];
    };
    /** Taken down (mount() removes its listeners): stop the cloth's timers. */
    destroy(): void;
    #private;
}
