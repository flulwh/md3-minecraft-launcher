// Types for moon-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Moon {
    /**
     * @param {HTMLElement} root  the .moon element (it holds the canvas)
     * @param {{ state?: keyof typeof MODES, size?: number, speed?: number, paused?: boolean, level?: number }} [options]
     */
    constructor(root: HTMLElement, { state, size, speed, paused, level }?: {
        state?: keyof typeof MODES;
        size?: number;
        speed?: number;
        paused?: boolean;
        level?: number;
    });
    root: HTMLElement;
    cv: HTMLCanvasElement;
    g: CanvasRenderingContext2D;
    reduce: MediaQueryList;
    t: number;
    sweep: number;
    spin: number;
    p: {
        move: number;
        cover: number;
        scan: number;
        breathe: number;
        swell: number;
        red: number;
        spin: number;
    };
    raf: number;
    visible: boolean;
    io: IntersectionObserver;
    themes: MutationObserver;
    onVis: () => void;
    /** Change any of state, size, speed, paused, level. */
    set({ state, size, speed, paused, level }?: {}): void;
    state: any;
    speed: number;
    paused: any;
    level: any;
    colours: {
        th: string;
        ink: any;
        danger: any;
    };
    destroy(): void;
    size: any;
    dots: {
        x: number;
        y: number;
        z: number;
        th: number;
        ph: number;
    }[];
    dpr: number;
    dot: number;
    last: any;
    #private;
}
declare namespace MODES {
    namespace idle {
        let move: number;
        let cover: number;
        let scan: number;
        let breathe: number;
        let swell: number;
        let red: number;
        let spin: number;
    }
    namespace listening {
        let move_1: number;
        export { move_1 as move };
        let cover_1: number;
        export { cover_1 as cover };
        let scan_1: number;
        export { scan_1 as scan };
        let breathe_1: number;
        export { breathe_1 as breathe };
        let swell_1: number;
        export { swell_1 as swell };
        let red_1: number;
        export { red_1 as red };
        let spin_1: number;
        export { spin_1 as spin };
    }
    namespace thinking {
        let move_2: number;
        export { move_2 as move };
        let cover_2: number;
        export { cover_2 as cover };
        let scan_2: number;
        export { scan_2 as scan };
        let breathe_2: number;
        export { breathe_2 as breathe };
        let swell_2: number;
        export { swell_2 as swell };
        let red_2: number;
        export { red_2 as red };
        let spin_2: number;
        export { spin_2 as spin };
    }
    namespace searching {
        let move_3: number;
        export { move_3 as move };
        let cover_3: number;
        export { cover_3 as cover };
        let scan_3: number;
        export { scan_3 as scan };
        let breathe_3: number;
        export { breathe_3 as breathe };
        let swell_3: number;
        export { swell_3 as swell };
        let red_3: number;
        export { red_3 as red };
        let spin_3: number;
        export { spin_3 as spin };
    }
    namespace speaking {
        let move_4: number;
        export { move_4 as move };
        let cover_4: number;
        export { cover_4 as cover };
        let scan_4: number;
        export { scan_4 as scan };
        let breathe_4: number;
        export { breathe_4 as breathe };
        let swell_4: number;
        export { swell_4 as swell };
        let red_4: number;
        export { red_4 as red };
        let spin_4: number;
        export { spin_4 as spin };
    }
    namespace done {
        let move_5: number;
        export { move_5 as move };
        let cover_5: number;
        export { cover_5 as cover };
        let scan_5: number;
        export { scan_5 as scan };
        let breathe_5: number;
        export { breathe_5 as breathe };
        let swell_5: number;
        export { swell_5 as swell };
        let red_5: number;
        export { red_5 as red };
        let spin_5: number;
        export { spin_5 as spin };
    }
    namespace error {
        let move_6: number;
        export { move_6 as move };
        let cover_6: number;
        export { cover_6 as cover };
        let scan_6: number;
        export { scan_6 as scan };
        let breathe_6: number;
        export { breathe_6 as breathe };
        let swell_6: number;
        export { swell_6 as swell };
        let red_6: number;
        export { red_6 as red };
        let spin_6: number;
        export { spin_6 as spin };
    }
}
export {};
