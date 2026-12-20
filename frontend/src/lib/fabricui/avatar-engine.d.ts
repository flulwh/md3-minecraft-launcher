// Types for avatar-engine.js, made from its JSDoc by Fabric Kit's registry build.
/**
 * Draw the weave for one avatar (into its img.avatar__weave, made if missing).
 * @param {HTMLElement} el  the .avatar, with data-name
 */
export function weave(el: HTMLElement): void;
/**
 * Turn a wrapped avatar into a speaker (its cloth stage is used if it's there).
 * @param {HTMLElement} wrap  the .avatar-speaker, holding one .avatar
 */
export function speaker(wrap: HTMLElement): {
    veil: ClothDrop;
    /** @param {boolean} on */
    speak(on: boolean): void;
};
import { ClothDrop } from "./cloth-drop";
