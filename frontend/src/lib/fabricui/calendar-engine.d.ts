// Types for calendar-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class CalendarDropdown {
    /**
     * @param {HTMLElement} root the .cal element
     * @param {{ start?: Date | null, end?: Date | null, onChange?: (value: any) => void, mode?: "range" | "single", placeholder?: string }} [options]
     */
    constructor(root: HTMLElement, { start, end, onChange, mode, placeholder }?: {
        start?: Date | null;
        end?: Date | null;
        onChange?: (value: any) => void;
        mode?: "range" | "single";
        placeholder?: string;
    });
    root: HTMLElement;
    onChange: (value: any) => void;
    single: boolean;
    placeholder: string;
    today: Date;
    start: Date;
    end: Date;
    pending: boolean;
    committed: {
        start: Date;
        end: Date;
    };
    view: Date;
    trigger: Element;
    inner: Element;
    grid: Element;
    monthEl: Element;
    labelEl: Element;
    reduceMotion: boolean;
    veil: ClothDrop;
    get isOpen(): boolean;
    get value(): Date;
    open(): void;
    close(): void;
    toggle(): void;
    /**
     * (Fabric Kit) Set the value from outside (a controlled component), without
     * calling onChange: a range { start, end }, or a date (single) or null.
     * @param {Date | null | undefined} start
     * @param {Date | null} [end]
     */
    setValue(start: Date | null | undefined, end?: Date | null): void;
    /** (Fabric Kit) Stop its timers and the cloth's frames when the component goes. */
    destroy(): void;
    pick(date: any): void;
    closeTimer: NodeJS.Timeout;
    shiftMonth(dir: any, focusDay: any): void;
    #private;
}
import { ClothDrop } from "./cloth-drop";
