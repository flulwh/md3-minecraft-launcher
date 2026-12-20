// Types for dialog-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * Dialog: modal. Opens from its trigger; focus starts on the safe action
 * and stays inside (Tab wraps); Escape or a backdrop click closes; focus
 * goes back to the trigger. The panel pops in from the centre with fabric
 * edges and fades out quietly.
 */
export class Dialog {
    /**
     * @param {HTMLElement} root  the .dlg element
     * @param {{ trigger: HTMLElement, backdrop: HTMLElement, onClose?: (reason: string) => void }} options
     */
    constructor(root: HTMLElement, { trigger, backdrop, onClose }: {
        trigger: HTMLElement;
        backdrop: HTMLElement;
        onClose?: (reason: string) => void;
    });
    inner: Element;
    veil: ClothDrop;
    get isOpen(): any;
    open(): void;
    close(reason?: string): void;
    #private;
}
import { ClothDrop } from "./cloth-drop";
