// Types for cloth-drop.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * cloth-drop.js — the library's open/close motion, shared by every component
 * that drops open (calendar, accordion, …).
 *
 * ClothDrop: the open/close motion.
 *
 * Open is a dropped cloth: the panel falls under gravity from behind the
 * trigger (the calendar rides its bottom edge), the top edge catches, the
 * fabric stretches a touch and springs back, a wave runs up from the hem and
 * the drape folds and sway it was thrown into settle.
 *
 * The falling cloth is one finely subdivided WebGL mesh, textured with the
 * browser's own rendering of the calendar (the real HTML + CSS + Geist, drawn
 * through an SVG foreignObject), so its text is pixel-identical to the page.
 * Fold shadows and sheen are Bayer-dithered; a flat cloth has none, so the
 * hand-off to the live calendar at the end is invisible. Textures are
 * prepared ahead of time, whenever the calendar's content changes.
 *
 * Close is a plain collapse on the real panel (no cloth): the FAQ card's
 * power3.inOut height tween, the content pinned to the bottom edge so it
 * slides up under the trigger, fading 1 → 0.15 on p².
 *
 * Markup it expects (class names are the component's own):
 *   root    gets [data-visible] while the panel shows, [data-cloth] while the
 *           cloth is drawn (style the real body opacity:0 under [data-cloth])
 *   body    the panel; tucked `tuck` px up behind the trigger (margin-top:-tuck,
 *           padding-top:tuck); overflow:hidden
 *   inner   the content inside the body
 *   stage   absolutely positioned at the body's top edge, holds `canvas`
 *   shadow  optional drop-shadow layer
 * Options:
 *   inflow  true when the panel takes up space in the layout (accordion): the
 *           body's height follows the falling cloth, so what's below moves with it.
 *           false when it overlays (dropdown).
 *   tuck    px the body tucks up behind its trigger (15); 0 for panels with no
 *           trigger, like toasts, which drop in from their own top edge.
 */
export class ClothDrop {
    static G: number;
    static V0: number;
    static CATCH: {
        w: number;
        z: number;
    };
    static BOUNCE: number;
    static IMPACT_FOLD: number;
    static IMPACT_SWAY: number;
    static RIPPLE: number;
    static CLOSE: {
        ms: number;
        ease: (t: any) => number;
    };
    static GX: number;
    static GY: number;
    static FOCAL: number;
    static LAMBDA: number;
    static AMAX: number;
    static BILLOW: number;
    static SWAY: number;
    static A_SPRING: {
        w: number;
        z: number;
    };
    static S_SPRING: {
        w: number;
        z: number;
    };
    static PAD: number;
    static TOP: number;
    static DITHER: number;
    static BILLOW_SWEEP: number;
    static FOLD: {
        wl: number;
        wr: number;
        wy: number;
        openTime: number;
        closeTime: number;
        peekT: number;
        windows: number[][];
        focal: number;
        puff: number;
        grid: number;
        gravity: number;
        followXY: number;
        followZ: number;
        hold: number;
        damp: number;
        airZ: number;
        thick: number;
        iters: number;
        holdIters: number;
        crease: number;
        settle: number;
        reach: number;
        liftBase: number;
        lift: number;
        liftMax: number;
    };
    /**
     * Fold: a sheet of thin fabric folded like a walking map. Rolled in thirds
     * across (the left third in over the middle, the right third over both),
     * then in half, the bottom up over the top, so the back of the
     * bottom-middle panel is the cover. The folded packet sits in the middle
     * of where the open sheet goes.
     *
     * The cloth is simulated: a grid of particles joined by distance
     * constraints (stretch, shear, a little bending), with inertia, gravity
     * while it moves, air drag, and a table it lies on with friction. A guide
     * says where hands would take it: each fold's crease rolls out along the
     * cloth while what's left of the flap is carried over (#fabric). The cloth
     * follows the guide loosely, so it lags, sags, swings past and settles on
     * its own. Each particle has a floor (the layer really beneath it, or the
     * table), so layers rest on each other and never pass through.
     *
     * The picture is the guide's exact shape (fine, crisp folds) plus the
     * cloth's own movement on top of it, smoothly interpolated. At rest that
     * movement eases to nothing, so the folded packet is exact and the open
     * sheet hands off to the live one pixel for pixel.
     *
     * unfold() opens it (the half first, then the right third, then the left,
     * overlapping); fold() runs it back; peek(on) lifts the cover's edge.
     * Needs the mesh from ClothDrop.foldMesh(W, H) and setBack(canvas): the
     * sheet's other side, the body's size.
     */
    static foldMesh(W: any, H: any, step?: number, fine?: number): {
        u: number[];
        v: number[];
    };
    /**
     * The page's fonts as data URLs (an SVG image can't load outside files), so
     * the snapshot's text is the page's text. Every @font-face the page can see
     * (next/font, your own CSS, or a Google Fonts stylesheet). Fetched once.
     */
    static fontCss(): any;
    /**
     * The pixel density the cloth and its picture are drawn at: the screen's
     * (devicePixelRatio), times the pinch zoom when the page is zoomed in that
     * way (devicePixelRatio doesn't see pinch or screen zoom, so the picture was
     * made at 1:1 and then magnified, and its text went soft). Capped so a
     * large cloth's picture stays a sensible size.
     */
    static density(w: any, h: any): number;
    constructor({ root, body, inner, stage, canvas, shadow, onHidden, inflow, tuck, mesh, shade, pad }: {
        root: any;
        body: any;
        inner: any;
        stage: any;
        canvas: any;
        shadow?: any;
        onHidden: any;
        inflow?: boolean;
        tuck?: number;
        mesh?: any;
        shade?: string;
        pad?: number;
    });
    gu: any;
    gv: any;
    craf: number;
    reduce: MediaQueryList;
    top: number;
    hc: number;
    h: number;
    v: number;
    A: number;
    vA: number;
    S: number;
    vS: number;
    phi: number;
    raf: number;
    token: number;
    frame(now: any): void;
    popFrame(now: any): void;
    voiceFrame(now: any): void;
    cushionFrame(now: any): void;
    foldFrame(now: any): void;
    gl: any;
    show(): Promise<void>;
    /** Close: a plain collapse of the real panel. */
    hide(): void;
    ripple: {
        a: number;
        t: number;
    };
    rip: number;
    /**
     * Pop: for panels that appear in place (dialogs). Fades in while scaling up
     * from 95% from the centre on a soft spring; a light ripple runs around the
     * edges only, like fabric settling, and fades; then it lands exactly flat
     * and dissolves into the live panel.
     */
    pop(): Promise<void>;
    uraf: number;
    popping: boolean;
    sliding: boolean;
    rippling: boolean;
    shaking: boolean;
    voicing: boolean;
    pt: number;
    alpha: number;
    phase: string;
    last: any;
    /** Unpop: a quick, quiet exit, 140ms fade with a slight scale-down. No cloth. */
    unpop(): void;
    flat: number;
    fadeT: NodeJS.Timeout;
    /**
     * Slide: for sheets. The panel is pulled in from the side like a length of
     * fabric: its leading edge leads (bowed, the corners trailing a touch), the
     * rest follows a beat behind and billows softly with the speed, the edge
     * lands with a little give, and a wave runs back across the cloth from the
     * edge that stopped first. Then it lies flat and hands off to the live panel.
     * `dist` is how far off to start, in px; `dir` is the way it travels:
     * "up" (in from below, a bottom sheet) or "left" (in from the right).
     */
    slide(dist: any, dir?: string): Promise<void>;
    sdir: string;
    sd: any;
    extraB: any;
    extraR: any;
    /** Unslide: back out the way it came, ease-in, 260ms. No cloth. */
    unslide(): void;
    /**
     * swapIn: for content that swaps in place (tabs). The panel stays put; its
     * new content fades in while settling a few px in from the side it came
     * from, and a wave runs through the fabric from that side. The edges hold
     * still (the wave lives inside the panel), so the panel's outline never
     * doubles against the live one underneath.
     *
     * Expects the live body to stay visible under [data-cloth] with only its
     * content hidden: the cloth fades in over it, and where they're the same
     * (the panel's background) nothing changes.
     * `dir` is 1 when the new content comes from the right, -1 from the left.
     */
    swapIn(dir?: number): Promise<void>;
    rdir: number;
    /**
     * Speak: for someone talking (an avatar). While on, the element turns to
     * cloth and soft ripples run out from its middle with a voice-like rhythm,
     * swelling it a touch; off, the voice dies away, the cloth lies flat and it
     * hands back to the live element, pixel for pixel. speak(true) again while
     * it's still settling just picks the voice back up.
     */
    speak(on: any): Promise<void>;
    /**
     * Billow: for something waiting (a skeleton). While on, it turns to cloth
     * and a slow wave rolls across it, again and again, its folds lit by the
     * dither; off, the wave dies away, the cloth lies flat and hands back to the
     * live element, pixel for pixel, then calls onRest (if set).
     */
    billow(on: any): Promise<void>;
    vTarget: number;
    loopKind: any;
    vl: number;
    onRest: any;
    /**
     * Cushion: for a drop target. While something is dragged over it, it turns
     * to cloth held at its edges, like fabric stretched on a frame, and sags
     * under the pointer (following it smoothly). impact(x, y) is the drop: the
     * weight lands, the cloth dips and bounces back, and a ring runs out from
     * where it hit; then it lies flat and hands back to the live element, pixel
     * for pixel, and calls onRest (if set). cushion(false) without a drop just
     * lets it spring back. Coordinates are in the element's own px.
     */
    cushion(on: any, x: any, y: any): Promise<void>;
    cOn: boolean;
    cushionTo(x: any, y: any): void;
    ctx: any;
    cty: any;
    impact(x: any, y: any): Promise<void>;
    ti: number;
    tix: any;
    tiy: any;
    cushioning: boolean;
    cx: any;
    cy: any;
    vcx: number;
    vcy: number;
    D: number;
    vD: number;
    /**
     * Shake: error feedback for something already on screen (an input). It's
     * flicked like a piece of cloth: a sideways wobble that travels along it
     * (the far end a beat behind the near one), with a wave and its dithered
     * light running through, dying away fast; then it lies flat and hands
     * back to the live element, pixel for pixel.
     * Content that changes mid-shake should call cut() first.
     */
    shake(): Promise<void>;
    /** The sheet's other side (a canvas the body's size, at the screen's density). */
    setBack(cv: any): void;
    /** Show it folded, no animation (the initial state). Resolves once it's drawn. */
    folded(): Promise<void>;
    fopen: boolean;
    /** Open it. From folded, or mid-fold (it turns round). */
    unfold(): Promise<void>;
    fpeek: any;
    /** Fold it back up. From open (the live sheet), or mid-unfold. */
    fold(): Promise<void>;
    /**
     * Take hold of the open sheet at (x, y), body coords: the nearest point of
     * the cloth follows the hand from then on (drag), lifting as it's pulled,
     * and the rest follows because the cloth keeps its length. Fold a corner
     * over, bunch it up; on release() it relaxes, lies down and returns to its place,
     * then hands back to the live sheet. Resolves false if it can't be held
     * now (folding up, or no WebGL).
     */
    grab(x: any, y: any): Promise<boolean>;
    drag(x: any, y: any): void;
    release(): void;
    /** Lift the cover's edge a little (hovering the folded packet), or let it down. */
    peek(on: any): void;
    folding: boolean;
    fa: any;
    fv: number[];
    fT: any;
    ftw: any;
    fsettle: any;
    fdk: number;
    fmot: number;
    fclock: any;
    frest: any;
    fsh: {
        a: number;
        p: number;
        w: number;
        R: number;
        ca: number;
        sa: number;
    }[];
    fdx: number;
    fdy: number;
    froll: number[];
    sim: {
        NX: number;
        NY: number;
        N: number;
        m: Float32Array<ArrayBuffer>;
        pin: Uint8Array<ArrayBuffer>;
        hold: Float32Array<ArrayBuffer>;
        ca: Int32Array<ArrayBuffer>;
        cb: Int32Array<ArrayBuffer>;
        cl: Float32Array<ArrayBuffer>;
        cs: Float32Array<ArrayBuffer>;
        p: Float32Array<ArrayBuffer>;
        pp: Float32Array<ArrayBuffer>;
        t: Float32Array<ArrayBuffer>;
        d: Float32Array<ArrayBuffer>;
        floor: Float32Array<ArrayBuffer>;
        gapDn: Float32Array<ArrayBuffer>;
        gapUp: Float32Array<ArrayBuffer>;
        next: Int32Array<ArrayBuffer>;
        head: any;
        held: number;
        hand: number[];
        grab0: number[];
        loose: number;
        shead: any;
        col: {
            idx: Int32Array<ArrayBuffer>;
            wt: Float32Array<ArrayBuffer>;
            lw: Float32Array<ArrayBuffer>;
        };
        row: {
            idx: Int32Array<ArrayBuffer>;
            wt: Float32Array<ArrayBuffer>;
            lw: Float32Array<ArrayBuffer>;
        };
    };
    /**
     * Cut the cloth short and show the live panel now. For when the content
     * is about to change mid-animation (typing into a command menu): the
     * cloth's texture would no longer match, so the real panel takes over.
     */
    cut(): void;
    /** Jump straight to open or closed, no animation (initial state). */
    snap(open: any): void;
    /**
     * Stop everything: its owner is going away. The drawing context is let go
     * too, once the canvas has left the page (a canvas that's staying, as in a
     * remount, keeps it for the next ClothDrop).
     */
    destroy(): void;
    onHidden: any;
    /** Prepare the cloth texture for the body's current content, in the background. */
    prerender(): void;
    preT: NodeJS.Timeout;
    W: any;
    he: any;
    texUV: number[];
    texKey: any;
    texJob: {
        key: string;
        p: Promise<void>;
    };
    foldShade: number;
    CW: number;
    CH: number;
    dpr: number;
    snapX: any;
    snapY: number;
    landT: number;
    prog: any;
    loc: {
        aP: any;
        aN: any;
        aUV: any;
        uCanvas: any;
        uPad: any;
        uUV: any;
        uCell: any;
        uTex: any;
        uAlpha: any;
        uLX: any;
        uBack: any;
        uBackOn: any;
        uSmooth: any;
        uFold: any;
    };
    count: number;
    idxBuf: any;
    uvBuf: any;
    bP: Float32Array<ArrayBuffer>;
    bN: Float32Array<ArrayBuffer>;
    b3: Float32Array<ArrayBuffer>;
    pBuf: any;
    nBuf: any;
    tex: any;
    backTex0: any;
    fbox: number[];
    #private;
}
