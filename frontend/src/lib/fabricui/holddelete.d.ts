// Types for holddelete.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class HoldDelete {
    static HOLD: number;
    static BACK: number;
    static UNDO: number;
    /**
     * @param {HTMLElement} card the .hd-card
     * @param {{ onDelete?: (row: HTMLElement) => void, onUndo?: (row: HTMLElement) => void, onEmpty?: () => void }} [options]
     */
    constructor(card: HTMLElement, { onDelete, onUndo, onEmpty }?: {
        onDelete?: (row: HTMLElement) => void;
        onUndo?: (row: HTMLElement) => void;
        onEmpty?: () => void;
    });
    card: HTMLElement;
    list: Element;
    onDelete: (row: HTMLElement) => void;
    onUndo: (row: HTMLElement) => void;
    onEmpty: () => void;
    originals: Node[];
    reduce: boolean;
    active: {
        row: any;
        btn: any;
        item: any;
        box: {
            x: number;
            y: number;
            w: any;
            h: any;
            r: number;
        };
        at: number[];
        p: number;
        holding: boolean;
        phase: string;
        S: {
            nx: number;
            ny: number;
            n: number;
            sx: number;
            sy: number;
            cw: any;
            ch: any;
            box: any;
            p: Float32Array<ArrayBuffer>;
            q: Float32Array<ArrayBuffer>;
            pp: Float32Array<ArrayBuffer>;
            rp: Float32Array<ArrayBuffer>;
            r: Float32Array<ArrayBuffer>;
        };
        t: number;
    };
    canvas: HTMLCanvasElement;
    cloth: ClothSheet;
    W: number;
    H: number;
    kbd: any;
    last: any;
    raf: number;
    /** Put the original rows back, one after another (each opens up and fades in). */
    restore(): void;
    /** stop (the component is leaving the page): no frame, timer or GL context left running */
    destroy(): void;
    #private;
}
import { ClothSheet } from "./cloth-sheet";
