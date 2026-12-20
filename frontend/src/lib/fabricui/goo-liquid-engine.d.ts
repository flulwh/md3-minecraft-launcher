// Types for goo-liquid-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class GooLiquid {
    /**
     * @param {HTMLElement} root the .gl element
     * @param {{ value?: number, onChange?: (value: number) => void }} [options]
     */
    constructor(root: HTMLElement, { value, onChange }?: {
        value?: number;
        onChange?: (value: number) => void;
    });
    body: Element;
    head: Element;
    num: Element;
    handle: HTMLElement;
    value: number;
    W: number;
    b: {
        x: number;
        v: number;
    };
    h: {
        x: number;
        v: number;
    };
    t: number;
    pressed: boolean;
    /** a new value from outside (a controlled component): glides there, no onChange */
    set(v: any): void;
    /** stop (the component is leaving the page) */
    destroy(): void;
    #private;
}
