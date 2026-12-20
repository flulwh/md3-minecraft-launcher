// Types for toast-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * agent(): a toast that follows one task. Returns a handle to move it on:
 *   step({ title, description, state, progress, actions, expire })
 * Text changes slide in place; actions are buttons on the right (the
 * library's small buttons). Working and waiting toasts stay; done ones go
 * after `expire`; failed ones stay until you act.
 * @param {Toaster} toaster
 * @param {{ title: string, description?: string, state?: string, progress?: number }} options
 */
export function agent(toaster: Toaster, { title, description, state, progress }: {
    title: string;
    description?: string;
    state?: string;
    progress?: number;
}): {
    step({ title, description, state, progress, actions: acts, expire }: {
        title: any;
        description: any;
        state?: string;
        progress: any;
        actions?: any[];
        expire?: number;
    }): /*elided*/ any;
    dismiss(): void;
    readonly gone: boolean;
};
/**
 * Toaster: newest toast drops in on top; each dismisses itself after
 * `duration` (paused while the pointer is over the stack); at most `max`
 * show at once, the oldest leaving to make room.
 */
export class Toaster {
    /**
     * @param {HTMLElement} list  the .toasts list
     * @param {{ max?: number, duration?: number }} [options]
     */
    constructor(list: HTMLElement, { max, duration }?: {
        max?: number;
        duration?: number;
    });
    toasts: any[];
    paused: boolean;
    /**
     * @param {{ title: string, description?: string, kind?: string, action?: { label: string, onClick?: () => void } | null, duration?: number, agent?: boolean }} options
     */
    show({ title, description, kind, action, duration, agent }: {
        title: string;
        description?: string;
        kind?: string;
        action?: {
            label: string;
            onClick?: () => void;
        } | null;
        duration?: number;
        agent?: boolean;
    }): {
        el: HTMLLIElement;
        duration: number;
        left: number;
        gone: boolean;
    };
    /** Re-time a toast: dismiss it `ms` from now (0: keep it until acted on). */
    expire(t: any, ms: any): void;
    dismiss(t: any): void;
    /** Stop everything still running (timers, weaves): the toaster is leaving the page. */
    destroy(): void;
    #private;
}
/**
 * Weave: the agent toast's 1-bit dither patch. A 16×16 grid of 2px dots,
 * each lit when a value field beats its Bayer threshold (the same ordered
 * dither the cloth uses for its folds).
 *   working  the patch fills from the bottom with a soft, wavy top edge, and
 *            loose dots shimmer above it: fabric soaking up the work
 *   waiting  a slow breath from the middle
 *   done     fills, then settles into a tick knocked out of solid green
 *   failed   settles into a cross knocked out of solid red
 * It animates only while something is moving.
 */
export class Weave {
    static N: number;
    static BAYER: number[];
    /** @param {HTMLCanvasElement} canvas */
    constructor(canvas: HTMLCanvasElement);
    cv: HTMLCanvasElement;
    g: CanvasRenderingContext2D;
    state: string;
    p: number;
    target: number;
    settle: number;
    t: number;
    reduce: MediaQueryList;
    frame(now: any): void;
    set(state: any, progress: any): void;
    stop(): void;
    raf: number;
    last: any;
    #private;
}
