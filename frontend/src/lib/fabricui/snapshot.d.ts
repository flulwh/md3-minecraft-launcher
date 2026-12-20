// Types for snapshot.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
/**
 * snapshot.js — a picture of an element, drawn by the browser itself: its
 * real HTML and CSS (and the page's fonts, embedded) through an SVG
 * foreignObject, at the screen's pixel density, so the text on the cloth is
 * the text on the page. (ClothDrop makes its pictures the same way.)
 *
 *   const cv = await snapshot(el, root, { drop, style, height });
 *   el      what to draw, laid out as it is now (its own transform left out)
 *   root    the component's root: its classes, theme and the elements around
 *           it are carried into the picture, so its CSS matches as on the page
 *   drop    attributes to leave off the copy (a state that hides it, say)
 *   style   extra inline CSS for the copy (a background, a variable)
 *   height  draw only this much of it, from the top (a long list's first screen)
 * Returns a power-of-two canvas (so it can be mipmapped) with the picture in
 * its top-left corner: cv.scale is its pixels per CSS px, cv.cw × cv.ch the
 * picture's size in pixels.
 */
export function snapshot(el: any, root: any, { drop, style, height }?: {
    drop?: any[];
    style?: string;
}): Promise<HTMLCanvasElement>;
