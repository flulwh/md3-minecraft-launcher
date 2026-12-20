// Types for accordion-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * Accordion: one item open at a time (opening one collapses the other),
 * clicking the open one closes it. Arrow keys move between questions.
 */
export class Accordion {
    /**
     * @param {HTMLElement} root
     * @param {({ q: string, a: string[] } | HTMLElement)[]} items  questions to build, or `.acc__item`s already in root (rendered by accordion.tsx)
     * @param {{ open?: number, onChange?: (index: number) => void }} [options]  onChange: the open item's index (-1: none) after a click
     */
    constructor(root: HTMLElement, items: ({
        q: string;
        a: string[];
    } | HTMLElement)[], { open, onChange }?: {
        open?: number;
        onChange?: (index: number) => void;
    });
    root: HTMLElement;
    onChange: (index: number) => void;
    items: {
        el: HTMLElement;
        trigger: Element;
        inner: Element;
        cloth: any;
        readonly veil: any;
    }[];
    openIndex: number;
    toggle(i: any): void;
    /** Taken down (mount() removes its listeners): stop the cloths' timers. */
    destroy(): void;
    #private;
}
