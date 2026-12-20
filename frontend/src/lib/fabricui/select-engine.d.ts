// Types for select-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * Select: a single choice from a list. Opens on click / Enter / Space /
 * ArrowDown; arrows + Home/End move, Enter/Space picks, Escape closes,
 * typing jumps to the next option starting with that letter.
 */
export class Select {
    /**
     * @param {HTMLElement} root the .sel element
     * @param {{ options: ({ value: string, label: string, meta?: string, sep?: false } | { sep: true })[], value?: string, onChange?: (value: string) => void }} options
     */
    constructor(root: HTMLElement, { options, value, onChange }: {
        options: ({
            value: string;
            label: string;
            meta?: string;
            sep?: false;
        } | {
            sep: true;
        })[];
        value?: string;
        onChange?: (value: string) => void;
    });
    root: HTMLElement;
    options: ({
        value: string;
        label: string;
        meta?: string;
        sep?: false;
    } | {
        sep: true;
    })[];
    onChange: (value: string) => void;
    value: any;
    trigger: Element;
    list: Element;
    inner: Element;
    valueEl: Element;
    items: ({
        el: HTMLLIElement;
        value: string;
        label: string;
        meta?: string;
        sep?: false;
    } | {
        el: HTMLLIElement;
        sep: true;
    })[];
    veil: ClothDrop;
    get isOpen(): boolean;
    open(): void;
    close({ focus }?: {
        focus?: boolean;
    }): void;
    toggle(): void;
    /** (Fabric Kit) Set the value from outside (a controlled component), without calling onChange. */
    setValue(value: any): void;
    /** (Fabric Kit) Stop the cloth's timers and frames when the component goes. */
    destroy(): void;
    pick(value: any): void;
    active: any;
    #private;
}
import { ClothDrop } from "./cloth-drop";
