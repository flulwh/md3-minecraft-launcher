// Types for goo-steps-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class GooSteps {
    static INSET: number;
    /**
     * @param {HTMLElement} root the .gst element
     * @param {{ steps: string[], value?: number, onChange?: (index: number, step: string) => void }} options
     */
    constructor(root: HTMLElement, { steps, value, onChange }?: {
        steps: string[];
        value?: number;
        onChange?: (index: number, step: string) => void;
    });
    track: Element;
    fill: Element;
    knob: Element;
    dots: Element[];
    labels: Element[];
    handle: Element;
    n: number;
    value: number;
    W: number;
    k: {
        x: number;
        v: number;
    };
    sw: {
        x: number;
        v: number;
    };
    t: number;
    pressed: boolean;
    /** a new step from outside (a controlled component): glides there, no onChange */
    set(i: any): void;
    /** stop (the component is leaving the page) */
    destroy(): void;
    #private;
}
