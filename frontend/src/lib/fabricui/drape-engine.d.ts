// Types for drape-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Drape {
    /**
     * @param {HTMLElement} root  the .drape element (it holds the canvas)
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
    spin: number;
    p: {
        wrap: number;
        lift: number;
        wave: number;
        tremble: number;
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
    dpr: number;
    n: number;
    dot: number;
    last: any;
    #private;
}
declare namespace MODES {
    namespace idle {
        let wrap: number;
        let lift: number;
        let wave: number;
        let tremble: number;
        let swell: number;
        let red: number;
        let spin: number;
    }
    namespace listening {
        let wrap_1: number;
        export { wrap_1 as wrap };
        let lift_1: number;
        export { lift_1 as lift };
        let wave_1: number;
        export { wave_1 as wave };
        let tremble_1: number;
        export { tremble_1 as tremble };
        let swell_1: number;
        export { swell_1 as swell };
        let red_1: number;
        export { red_1 as red };
        let spin_1: number;
        export { spin_1 as spin };
    }
    namespace thinking {
        let wrap_2: number;
        export { wrap_2 as wrap };
        let lift_2: number;
        export { lift_2 as lift };
        let wave_2: number;
        export { wave_2 as wave };
        let tremble_2: number;
        export { tremble_2 as tremble };
        let swell_2: number;
        export { swell_2 as swell };
        let red_2: number;
        export { red_2 as red };
        let spin_2: number;
        export { spin_2 as spin };
    }
    namespace searching {
        let wrap_3: number;
        export { wrap_3 as wrap };
        let lift_3: number;
        export { lift_3 as lift };
        let wave_3: number;
        export { wave_3 as wave };
        let tremble_3: number;
        export { tremble_3 as tremble };
        let swell_3: number;
        export { swell_3 as swell };
        let red_3: number;
        export { red_3 as red };
        let spin_3: number;
        export { spin_3 as spin };
    }
    namespace speaking {
        let wrap_4: number;
        export { wrap_4 as wrap };
        let lift_4: number;
        export { lift_4 as lift };
        let wave_4: number;
        export { wave_4 as wave };
        let tremble_4: number;
        export { tremble_4 as tremble };
        let swell_4: number;
        export { swell_4 as swell };
        let red_4: number;
        export { red_4 as red };
        let spin_4: number;
        export { spin_4 as spin };
    }
    namespace done {
        let wrap_5: number;
        export { wrap_5 as wrap };
        let lift_5: number;
        export { lift_5 as lift };
        let wave_5: number;
        export { wave_5 as wave };
        let tremble_5: number;
        export { tremble_5 as tremble };
        let swell_5: number;
        export { swell_5 as swell };
        let red_5: number;
        export { red_5 as red };
        let spin_5: number;
        export { spin_5 as spin };
    }
    namespace error {
        let wrap_6: number;
        export { wrap_6 as wrap };
        let lift_6: number;
        export { lift_6 as lift };
        let wave_6: number;
        export { wave_6 as wave };
        let tremble_6: number;
        export { tremble_6 as tremble };
        let swell_6: number;
        export { swell_6 as swell };
        let red_6: number;
        export { red_6 as red };
        let spin_6: number;
        export { spin_6 as spin };
    }
}
export {};
