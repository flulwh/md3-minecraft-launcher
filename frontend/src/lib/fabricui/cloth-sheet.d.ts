// Types for cloth-sheet.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class ClothSheet {
    static SP: number;
    static ITERS: number;
    static HZ: number;
    static G: number;
    static F: number;
    static "__#private@#cr"(a: any, b: any, c: any, d: any): number;
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {{ tint?: number[], opacity?: number[], hem?: boolean }} [options]
     */
    constructor(canvas: HTMLCanvasElement, { tint, opacity, hem }?: {
        tint?: number[];
        opacity?: number[];
        hem?: boolean;
    });
    canvas: HTMLCanvasElement;
    hem: boolean;
    ownTint: boolean;
    tint: number[];
    fold: number;
    opacity: number[];
    gl: WebGL2RenderingContext;
    acc: number;
    get ok(): boolean;
    resize(W: any, H: any): void;
    dpr: number;
    W: number;
    H: number;
    build(box: any, offX?: number): {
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
    step(dt: any, pins: any): void;
    prog: WebGLProgram;
    u: {};
    vbo: WebGLBuffer;
    ibo: WebGLBuffer;
    clear(): void;
    draw({ alpha, clip, round }?: {
        alpha?: number;
        clip?: any;
        round?: number;
    }): void;
    vS: any;
    #private;
}
