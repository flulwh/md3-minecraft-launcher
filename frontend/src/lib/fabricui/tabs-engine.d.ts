// Types for tabs-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * Tabs: automatic activation (arrow keys move and select, wrapping; Home and
 * End jump). The highlight slides under the chosen tab; the new panel's
 * content ripples in from that side. Typed values are written back into the
 * markup when you leave a tab, so its cloth shows what the fields hold.
 */
export class Tabs {
    /**
     * @param {HTMLElement} root  the .tabs
     * @param {{ start?: number, onChange?: (i: number) => void }} [options]
     */
    constructor(root: HTMLElement, { start, onChange }?: {
        start?: number;
        onChange?: (i: number) => void;
    });
    onChange: (i: number) => void;
    list: Element;
    indicator: Element;
    slide: GooSlide;
    tabs: Element[];
    panels: any[];
    i: number;
    /**
     * @param {number} i
     * @param {boolean} [user]  from a click or a key (onChange is told)
     */
    select(i: number, user?: boolean): void;
    #private;
}
import { GooSlide } from "./goo-slide";
