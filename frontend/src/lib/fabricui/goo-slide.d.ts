// Types for goo-slide.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class GooSlide {
    static LEAD: {
        w: number;
        z: number;
    };
    static TRAIL: {
        w: number;
        z: number;
    };
    static SQUASH: number;
    /** One damped spring step, substepped so it's stable at any frame rate. */
    static "__#private@#spring"(s: any, target: any, w: any, z: any, dt: any): void;
    /**
     * @param {HTMLElement} el the highlight
     * @param {{ axis?: "x" | "y", keepCross?: boolean }} [options]
     */
    constructor(el: HTMLElement, { axis, keepCross }?: {
        axis?: "x" | "y";
        keepCross?: boolean;
    });
    reduce: MediaQueryList;
    a: {
        x: number;
        v: number;
    };
    b: {
        x: number;
        v: number;
    };
    tick(now: any): void;
    to(target: any, instant?: boolean): void;
    cross: any;
    crossSize: any;
    ta: any;
    tb: any;
    size: any;
    squash: number;
    placed: boolean;
    raf: number;
    forward: boolean;
    last: any;
    #private;
}
