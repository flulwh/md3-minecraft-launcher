// Types for goo-range-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class GooRange {
    /**
     * @param {HTMLElement} root the .gr element
     * @param {{ min?: number, max?: number, step?: number, values?: number[], format?: (v: number) => string, onChange?: (values: number[]) => void }} [options]
     */
    constructor(root: HTMLElement, { min, max, step, values, format, onChange }?: {
        min?: number;
        max?: number;
        step?: number;
        values?: number[];
        format?: (v: number) => string;
        onChange?: (values: number[]) => void;
    });
    track: Element;
    fill: Element;
    knobs: Element[];
    handles: Element[];
    values: number[];
    W: number;
    k: {
        x: number;
        v: number;
    }[];
    t: number[];
    sw: {
        x: number;
        v: number;
    }[];
    held: number;
    /** new values from outside (a controlled component): glides there, no onChange */
    set(values: any): void;
    /** stop (the component is leaving the page) */
    destroy(): void;
    #private;
}
