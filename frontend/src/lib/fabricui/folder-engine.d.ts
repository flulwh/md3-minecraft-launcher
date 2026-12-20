// Types for folder-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Folder {
    static HZ: number;
    static P: number;
    static OPEN: number;
    static LEAN: number;
    static HOVER: number;
    static TAB: number;
    static TAB_H: number;
    static SEAM: number;
    static PAD: number;
    static CELL: number;
    /** The back's outline (a tab on the left, sloping down to the top edge), inset by i px for its seam. */
    static outline(W: any, H: any, i?: number): string;
    /** A rounded box, inset by i px (the front's seam). */
    static box(W: any, H: any, i: any, r: any): string;
    /**
     * @param {HTMLElement} root
     * @param {{ open?: boolean, onOpenChange?: (open: boolean) => void }} [options]
     */
    constructor(root: HTMLElement, { open, onOpenChange }?: {
        open?: boolean;
        onOpenChange?: (open: boolean) => void;
    });
    frameEl: Element;
    backEl: Element;
    frontEl: Element;
    canvas: Element;
    reduce: MediaQueryList;
    open: boolean;
    o: number;
    ov: number;
    hover: boolean;
    grab: {
        id: any;
        x0: any;
        y0: any;
        o0: number;
        fh: any;
        v: number;
        t: any;
        moved: boolean;
    };
    papers: any[];
    px: number;
    py: number;
    pvx: number;
    pvy: number;
    tx: number;
    ty: number;
    hv: number;
    hvv: number;
    on: boolean;
    pr: number;
    prv: number;
    ax: number;
    ay: number;
    gx: number;
    gy: number;
    gvx: number;
    gvy: number;
    gtx: number;
    gty: number;
    wb: number;
    wbv: number;
    tex: any;
    raf: number;
    frame(now: any): void;
    focused: boolean;
    get isOpen(): boolean;
    toggle(): void;
    setOpen(open: any, quiet?: boolean): void;
    set({ onOpenChange }?: {}): void;
    onOpenChange: any;
    destroy(): void;
    dead: boolean;
    seen: boolean;
    last: any;
    acc: number;
    gl: any;
    prog: any;
    loc: {
        aP: any;
        aN: any;
        aUV: any;
        uCanvas: any;
        uUV: any;
        uTex: any;
        uTilt: any;
    };
    idxBuf: any;
    uvBuf: any;
    pBuf: any;
    nBuf: any;
    mesh: {
        W: any;
        H: any;
        NX: number;
        NY: number;
        count: number;
        pos: Float32Array<ArrayBuffer>;
        bP: Float32Array<ArrayBuffer>;
        bN: Float32Array<ArrayBuffer>;
    };
    warmT: NodeJS.Timeout;
    jobKey: any;
    size: {
        W: any;
        H: any;
    };
    #private;
}
