// Types for scrubber-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Scrubber {
    static WAVE: {
        reach: number;
        spread: number;
        stiff: number;
        damp: number;
        tie: number;
        lit: number;
    };
    static CARD: {
        delay: number;
        linger: number;
        gap: number;
    };
    /**
     * @param {HTMLElement} root  the .scrub element
     * @param {{ orientation?: "vertical" | "horizontal", onSelect?: (index: number) => void }} [options]
     */
    constructor(root: HTMLElement, { orientation, onSelect }?: {
        orientation?: "vertical" | "horizontal";
        onSelect?: (index: number) => void;
    });
    root: HTMLElement;
    onSelect: (index: number) => void;
    rail: HTMLElement;
    reduce: MediaQueryList;
    at: number;
    hot: number;
    raf: number;
    mo: MutationObserver;
    ro: ResizeObserver;
    dragging: boolean;
    /** @param {"vertical" | "horizontal"} o */
    setOrientation(o: "vertical" | "horizontal"): void;
    vertical: boolean;
    /** Pick an item: it becomes the current one (aria-current), and onSelect hears of it. */
    select(i: any): void;
    destroy(): void;
    ticks: Element[];
    lines: HTMLElement[];
    L: Float32Array<ArrayBuffer>;
    V: Float32Array<ArrayBuffer>;
    r: DOMRect;
    pos: number[];
    leaveT: NodeJS.Timeout;
    last: any;
    cardRoot: HTMLDivElement;
    cardBody: HTMLElement;
    cardInner: HTMLElement;
    card: ClothDrop;
    cardT: NodeJS.Timeout;
    #private;
}
import { ClothDrop } from "./cloth-drop";
