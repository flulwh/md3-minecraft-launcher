// Types for textarea-grip.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class TextareaGrip {
    /**
     * @param {HTMLTextAreaElement} textarea  the box to resize
     * @param {HTMLElement} grip              the corner grip; holds an <svg> with three <circle>s
     */
    constructor(textarea: HTMLTextAreaElement, grip: HTMLElement);
    t: HTMLTextAreaElement;
    grip: HTMLElement;
    dots: SVGCircleElement[];
    reduce: MediaQueryList;
    h: {
        x: number;
        v: number;
    };
    hTo: any;
    held: {
        x: number;
        v: number;
    };
    lag: {
        x: number;
        v: number;
    }[];
    drag: {
        id: any;
        y0: any;
        h0: any;
        real: any;
    };
    tap: number;
    raf: number;
    last: number;
    naturalH: number;
    cur: any;
    cursor: string;
    destroy(): void;
    #private;
}
