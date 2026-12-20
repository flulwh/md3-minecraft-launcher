// Types for combobox-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Combobox {
    static CHEVRON: string;
    static X: string;
    static PLUS: string;
    static "__#private@#uid": number;
    /**
     * @param {HTMLElement} root
     * @param {any} o  the options above
     */
    constructor(root: HTMLElement, o: any);
    root: HTMLElement;
    o: any;
    options: any;
    multi: any;
    value: any;
    query: string;
    active: number;
    field: Element;
    input: Element;
    list: Element;
    inner: Element;
    lead: Element;
    stage: Element;
    svg: (d: any, cls?: string) => string;
    veil: ClothDrop;
    get isOpen(): boolean;
    /**
     * A value set from code (a string, or an array with multiple): the field,
     * the chips and the list follow, without calling onChange.
     * @param {any} v
     */
    setValue(v: any): void;
    /**
     * New options from code (loaded later, say): the list, the field and the
     * chips follow. Created options are kept.
     * @param {any[]} options
     */
    setOptions(options: any[]): void;
    destroy(): void;
    open(): void;
    close({ restore }?: {
        restore?: boolean;
    }): void;
    items: Element[];
    #private;
}
import { ClothDrop } from "./cloth-drop";
