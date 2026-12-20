// Types for switch-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * Switch: a button with role="switch". Click (or Space/Enter, which buttons
 * already turn into clicks) toggles it. Pressing stretches the knob; a
 * sideways drag moves it 1:1 and lets go wherever it is closer to.
 * Clicking the row (its label) toggles it as well.
 */
export class Switch {
    /**
     * @param {HTMLButtonElement} el
     * @param {{ onChange?: (on: boolean) => void }} [options]
     */
    constructor(el: HTMLButtonElement, { onChange }?: {
        onChange?: (on: boolean) => void;
    });
    el: HTMLButtonElement;
    knob: Element;
    onChange: (on: boolean) => void;
    dragged: boolean;
    get checked(): boolean;
    set(on: any): void;
    dragX: number;
    #private;
}
