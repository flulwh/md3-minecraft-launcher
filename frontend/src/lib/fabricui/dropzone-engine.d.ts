// Types for dropzone-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Dropzone {
    /**
     * @param {HTMLElement} frame  the .dz
     * @param {{ onFiles?: (files: File[]) => void, multiple?: boolean, accept?: string, handoff?: number, settle?: number }} [options]
     */
    constructor(frame: HTMLElement, { onFiles, multiple, accept, handoff, settle }?: {
        onFiles?: (files: File[]) => void;
        multiple?: boolean;
        accept?: string;
        handoff?: number;
        settle?: number;
    });
    frame: HTMLElement;
    onFiles: (files: File[]) => void;
    handoff: number;
    prompt: Element;
    input: HTMLInputElement & {
        type: string;
        multiple: boolean;
        accept: string;
        hidden: boolean;
    };
    wrap: HTMLElement;
    veil: ClothDrop;
    depth: number;
    /** The zone is leaving: a hand-off still waiting doesn't happen. */
    destroy(): void;
    /** Is a page point over the frame? */
    contains(x: any, y: any): boolean;
    /** Something is being dragged in, at page point (x, y): the cloth starts to sag there. */
    dragEnter(x: any, y: any): void;
    dragMove(x: any, y: any): void;
    dragLeave(): void;
    /**
     * Files arrive (dropped, picked, or from code). `at` is in the drop area's px.
     * @param {File[]} files
     * @param {{ x: number, y: number }} [at]
     */
    drop(files: File[], at?: {
        x: number;
        y: number;
    }): void;
    handT: NodeJS.Timeout;
    /** The same, at a page point. */
    dropAt(files: any, x: any, y: any): void;
    /**
     * Makes `chip` a file that can be dragged onto the zone (mouse or touch),
     * or clicked / Enter'd to drop it in. While dragged, a copy of the chip
     * follows the pointer on a spring, leaning with its speed; over the frame
     * the cloth sags under it; let go over it and it's taken in, anywhere
     * else and it springs back home. `make()` returns a fresh file each time.
     */
    sample(chip: any, make: any): () => void;
    #private;
}
export class UploadList {
    static ICONS: {
        file: string;
        image: string;
        pdf: string;
        zip: string;
        video: string;
        x: string;
        tick: string;
        refresh: string;
    };
    static kind(name: any): "file" | "image" | "pdf" | "zip" | "video";
    static size(b: any): string;
    /**
     * @param {HTMLElement} list  the .up-list
     * @param {{ upload?: (file: any, o: { onProgress: (p: number) => void, signal: AbortSignal }) => Promise<unknown>, maxSize?: number, accept?: string[] | null, single?: boolean, onChange?: (count: number) => void }} [options]
     */
    constructor(list: HTMLElement, { upload, maxSize, accept, single, onChange }?: {
        upload?: (file: any, o: {
            onProgress: (p: number) => void;
            signal: AbortSignal;
        }) => Promise<unknown>;
        maxSize?: number;
        accept?: string[] | null;
        single?: boolean;
        onChange?: (count: number) => void;
    });
    live: Set<any>;
    timers: Set<any>;
    destroy(): void;
    destroyed: boolean;
    get count(): any;
    add(files: any): void;
    clear(): void;
    #private;
}
import { ClothDrop } from "./cloth-drop";
