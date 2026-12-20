// Types for sheet-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * Sheet: modal side panel. Opens from its trigger; focus moves into the
 * sheet and stays there (Tab wraps); Escape, the backdrop, ✕ or Cancel
 * close it; focus goes back to the trigger. Pulled in as cloth, pushed out
 * plainly.
 */
export class Sheet {
    /**
     * @param {HTMLElement} root  the .sheet
     * @param {{ trigger: HTMLElement, backdrop: HTMLElement, onClose?: (reason: string) => void }} options
     */
    constructor(root: HTMLElement, { trigger, backdrop, onClose }: {
        trigger: HTMLElement;
        backdrop: HTMLElement;
        onClose?: (reason: string) => void;
    });
    form: Element;
    veil: ClothDrop;
    get isOpen(): any;
    open(): void;
    close(reason?: string): void;
    #private;
}
import { ClothDrop } from "./cloth-drop";
