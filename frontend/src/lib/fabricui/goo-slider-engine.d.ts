// Types for goo-slider-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * GooSlider. The value is whole numbers between min and max; the picture is
 * all springs:
 *   knob x   follows the pointer, stiff and critically damped (silky, no wobble)
 *   drop x   follows the knob, looser and a little bouncy (it swings behind)
 *   lift     the drop rising out of the knob while pressed, with a little bob
 *   press    the knob swelling slightly while held
 * Keyboard: arrows ±1 (Shift ±10), Page Up/Down ±10, Home/End.
 */
export class GooSliderEngine {
    /**
     * @param {{ root: HTMLElement, track: HTMLElement, fill: HTMLElement, knob: HTMLElement, drop: HTMLElement, num: HTMLElement, handle: HTMLElement }} parts the slider's elements
     * @param {{ min?: number, max?: number, value?: number, onChange?: (value: number) => void }} [options]
     */
    constructor(parts: {
        root: HTMLElement;
        track: HTMLElement;
        fill: HTMLElement;
        knob: HTMLElement;
        drop: HTMLElement;
        num: HTMLElement;
        handle: HTMLElement;
    }, { min, max, value, onChange }?: {
        min?: number;
        max?: number;
        value?: number;
        onChange?: (value: number) => void;
    });
    reduce: MediaQueryList;
    value: number;
    pressed: boolean;
    W: any;
    kx: {
        x: number;
        v: number;
    };
    dx: {
        x: number;
        v: number;
    };
    lift: {
        x: number;
        v: number;
    };
    swell: {
        x: number;
        v: number;
    };
    tx: number;
    tick(now: any): void;
    onDown: (e: any) => void;
    onKey: (e: any) => void;
    ro: ResizeObserver;
    /** stop everything (call when the slider leaves the page) */
    destroy(): void;
    /** new limits (keeps the value inside them) */
    setRange(min: any, max: any): void;
    min: any;
    max: any;
    /** silent: a value set from code (onChange isn't told). */
    set(v: any, { glide, silent }?: {
        glide?: boolean;
        silent?: boolean;
    }): void;
    keyHold: boolean;
    keyT: NodeJS.Timeout;
    last: any;
    raf: number;
    #private;
}
