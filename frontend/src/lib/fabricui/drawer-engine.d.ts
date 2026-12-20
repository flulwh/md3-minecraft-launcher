// Types for drawer-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Drawer {
    static SPRING: {
        w: number;
        z: number;
    };
    static CLOSE: {
        w: number;
        z: number;
    };
    static lastPointer: number;
    /**
     * @param {HTMLElement} root  the .drawer
     * @param {{ stops?: (number | "max")[] | null, start?: number, onChange?: (i: number) => void, onClose?: () => void, onOpen?: () => void }} [options]
     */
    constructor(root: HTMLElement, { stops, start, onChange, onClose, onOpen }?: {
        stops?: (number | "max")[] | null;
        start?: number;
        onChange?: (i: number) => void;
        onClose?: () => void;
        onOpen?: () => void;
    });
    onOpen: () => void;
    root: HTMLElement;
    modal: boolean;
    sheet: Element;
    handle: Element;
    content: Element;
    scrim: Element;
    stage: Element;
    stopsIn: (number | "max")[];
    onChange: (i: number) => void;
    onClose: () => void;
    reduce: MediaQueryList;
    y: number;
    vy: number;
    ty: number;
    raf: number;
    tick(now: any): void;
    veil: ClothDrop;
    at: number;
    get isOpen(): boolean;
    destroy(): void;
    get H(): any;
    /** Stops as translateY values (0 = all the way up), lowest first. */
    get stops(): number[];
    open(): void;
    lastFocus: Element;
    close(): void;
    snapTo(i: any, v?: number): void;
    spring: any;
    done: any;
    last: any;
    dragged: boolean;
    #private;
}
import { ClothDrop } from "./cloth-drop";
