// Types for popover-engine.js, made from its JSDoc by Fabric Kit's registry build.
/**
 * Popover: non-modal. The trigger toggles it. Opened from the keyboard,
 * focus moves to its first control; Escape closes and returns focus to the
 * trigger; a click outside or tabbing out closes it.
 */
export class Popover {
    /**
     * @param {HTMLElement} root  the .pop element
     * @param {{ onOpenChange?: (open: boolean) => void, onHidden?: () => void }} [options]
     */
    constructor(root: HTMLElement, { onOpenChange, onHidden }?: {
        onOpenChange?: (open: boolean) => void;
        onHidden?: () => void;
    });
    root: HTMLElement;
    onOpenChange: (open: boolean) => void;
    trigger: HTMLElement;
    inner: HTMLElement;
    veil: ClothDrop;
    mo: MutationObserver;
    get isOpen(): boolean;
    /** @param {boolean} [fromKeyboard] */
    toggle(fromKeyboard?: boolean): void;
    open(fromKeyboard?: boolean): Promise<void>;
    /** @param {boolean} [refocus] */
    close(refocus?: boolean): void;
    destroy(): void;
}
import { ClothDrop } from "./cloth-drop";
