// Types for holdbutton.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class HoldButton {
    static HOLD: number;
    static DRAIN: number;
    static RESET: number;
    static EXIT: number;
    /**
     * @param {HTMLElement} el the .hb button
     * @param {{ onConfirm?: () => void }} [options]
     */
    constructor(el: HTMLElement, { onConfirm }?: {
        onConfirm?: () => void;
    });
    el: HTMLElement;
    onConfirm: () => void;
    label: string;
    doneText: string;
    reduce: boolean;
    p: number;
    holding: boolean;
    phase: string;
    canvas: HTMLCanvasElement;
    bar: HTMLSpanElement;
    base: HTMLSpanElement;
    top: HTMLSpanElement;
    live: HTMLSpanElement;
    cloth: ClothSheet;
    w: number;
    h: number;
    box: {
        x: number;
        y: number;
        w: number;
        h: number;
        r: number;
    };
    off: number;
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
    last: any;
    raf: number;
    ex: any;
    resetT: NodeJS.Timeout;
    /** stop (the component is leaving the page): no frame, timer or GL context left running */
    destroy(): void;
    #private;
}
import { ClothSheet } from "./cloth-sheet";
