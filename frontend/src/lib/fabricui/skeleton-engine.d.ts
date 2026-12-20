// Types for skeleton-engine.js, made from its JSDoc by Fabric Kit's registry build.
/** Run the glint (one loop for the whole page, however many skeletons there are). Returns its stop. */
export function start(): () => void;
export namespace Skeleton {
    /**
     * How long n full passes of the glint take over an area (ms), so a loading
     * state can last exactly long enough to be seen: the nth band has just
     * left the far edge when this time is up.
     * @param {Element} area
     * @param {number} [n]
     */
    function passes(area: Element, n?: number): number;
}
