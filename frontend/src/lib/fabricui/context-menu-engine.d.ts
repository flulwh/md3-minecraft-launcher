// Types for context-menu-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/** Point-in-triangle (sign of the three edge cross products). */
export function inTriangle([px, py]: [any, any], [[ax, ay], [bx, by], [cx, cy]]: [[any, any], [any, any], [any, any]]): boolean;
export class ContextMenu {
    static open: any;
    static LONG_PRESS: number;
    static MARGIN: number;
    static "__#private@#uid": number;
    /**
     * @param {{ items: any[], onSelect?: (item: any, target: HTMLElement) => void, onOpen?: (target: HTMLElement, menu: ContextMenu) => void, label?: string }} options
     */
    constructor({ items, onSelect, onOpen, label }: {
        items: any[];
        onSelect?: (item: any, target: HTMLElement) => void;
        onOpen?: (target: HTMLElement, menu: ContextMenu) => void;
        label?: string;
    });
    onSelect: (item: any, target: HTMLElement) => void;
    onOpen: (target: HTMLElement, menu: ContextMenu) => void;
    root: HTMLDivElement;
    inner: Element;
    sub: Element;
    items: any[];
    main: {
        menu: any;
        items: any[];
        active: number;
    };
    veil: ClothDrop;
    subLevel: {
        menu: any;
        items: any[];
        active: number;
    };
    grace: {
        tri: any[][];
        until: number;
    };
    token: number;
    get isOpen(): boolean;
    /** Change an item (text, checked, disabled…) by id; the menu redraws. */
    set(id: any, patch: any): void;
    /**
     * @param {HTMLElement} area
     * @param {string | null} [selector]
     * @param {string | null} [ignore]
     */
    bind(area: HTMLElement, selector?: string | null, ignore?: string | null): this;
    openAt(x: any, y: any, target: any, { keyboard }?: {
        keyboard?: boolean;
    }): number;
    target: any;
    returnTo: any;
    openedAt: number;
    close({ instant, focus }?: {
        instant?: boolean;
        focus?: boolean;
    }): void;
    closeT: NodeJS.Timeout;
    lastHover: {
        i: any;
        pt: any[];
    };
    /** Taken down (mount() removes its listeners and its element on <body>): stop its timers. */
    destroy(): void;
    #private;
}
export namespace ContextMenu {
    let CHEVRON: string;
    let TICK: string;
}
import { ClothDrop } from "./cloth-drop";
