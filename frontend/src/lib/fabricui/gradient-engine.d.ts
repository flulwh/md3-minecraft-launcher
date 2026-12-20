// Types for gradient-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class GradientEngine {
    /**
     * @param {HTMLElement} root  the element to fill (its canvas is made here)
     * @param {{ variant?: "glass" | "silk" | "fluted" | "weave" | "beam" | "thermal" | "mesh", prism?: boolean, speed?: number, dither?: number, interactive?: boolean, paused?: boolean, colors?: readonly string[] }} [o]
     */
    constructor(root: HTMLElement, o?: {
        variant?: "glass" | "silk" | "fluted" | "weave" | "beam" | "thermal" | "mesh";
        prism?: boolean;
        speed?: number;
        dither?: number;
        interactive?: boolean;
        paused?: boolean;
        colors?: readonly string[];
    });
    root: HTMLElement;
    cv: Element;
    ownCanvas: boolean;
    gl: any;
    reduce: MediaQueryList;
    t: number;
    last: number;
    visible: boolean;
    ptr: {
        x: number;
        y: number;
        z: number;
        tx: number;
        ty: number;
        stir: number;
        inside: boolean;
    };
    progs: {};
    opts: {
        variant: string;
        speed: number;
        dither: number;
        interactive: boolean;
        paused: boolean;
        colors: any;
    };
    buf: any;
    ro: ResizeObserver;
    io: IntersectionObserver;
    themes: MutationObserver;
    onVis: () => void;
    onMove: (e: any) => void;
    onLeave: () => void;
    set(o?: {}): void;
    lastVariant: string;
    destroy(): void;
    target: any;
    pal: any;
    dark: boolean;
    scale: number;
    css: {
        w: number;
        h: number;
    };
    raf: number;
    #private;
}
