// Types for ripple-engine.js, made from its JSDoc by Fabric Kit's registry build.
/* eslint-disable */
export class Ripple {
    /**
     * @param {HTMLElement} root  the .ripple element (it holds the canvas)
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
    run: number;
    p: {
        fold: number;
        chase: number;
        sweep: number;
        fine: number;
        swell: number;
        red: number;
        spin: number;
        pace: number;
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
        let fold: number;
        let chase: number;
        let sweep: number;
        let fine: number;
        let swell: number;
        let red: number;
        let spin: number;
        let pace: number;
    }
    namespace listening {
        let fold_1: number;
        export { fold_1 as fold };
        let chase_1: number;
        export { chase_1 as chase };
        let sweep_1: number;
        export { sweep_1 as sweep };
        let fine_1: number;
        export { fine_1 as fine };
        let swell_1: number;
        export { swell_1 as swell };
        let red_1: number;
        export { red_1 as red };
        let spin_1: number;
        export { spin_1 as spin };
        let pace_1: number;
        export { pace_1 as pace };
    }
    namespace thinking {
        let fold_2: number;
        export { fold_2 as fold };
        let chase_2: number;
        export { chase_2 as chase };
        let sweep_2: number;
        export { sweep_2 as sweep };
        let fine_2: number;
        export { fine_2 as fine };
        let swell_2: number;
        export { swell_2 as swell };
        let red_2: number;
        export { red_2 as red };
        let spin_2: number;
        export { spin_2 as spin };
        let pace_2: number;
        export { pace_2 as pace };
    }
    namespace searching {
        let fold_3: number;
        export { fold_3 as fold };
        let chase_3: number;
        export { chase_3 as chase };
        let sweep_3: number;
        export { sweep_3 as sweep };
        let fine_3: number;
        export { fine_3 as fine };
        let swell_3: number;
        export { swell_3 as swell };
        let red_3: number;
        export { red_3 as red };
        let spin_3: number;
        export { spin_3 as spin };
        let pace_3: number;
        export { pace_3 as pace };
    }
    namespace speaking {
        let fold_4: number;
        export { fold_4 as fold };
        let chase_4: number;
        export { chase_4 as chase };
        let sweep_4: number;
        export { sweep_4 as sweep };
        let fine_4: number;
        export { fine_4 as fine };
        let swell_4: number;
        export { swell_4 as swell };
        let red_4: number;
        export { red_4 as red };
        let spin_4: number;
        export { spin_4 as spin };
        let pace_4: number;
        export { pace_4 as pace };
    }
    namespace done {
        let fold_5: number;
        export { fold_5 as fold };
        let chase_5: number;
        export { chase_5 as chase };
        let sweep_5: number;
        export { sweep_5 as sweep };
        let fine_5: number;
        export { fine_5 as fine };
        let swell_5: number;
        export { swell_5 as swell };
        let red_5: number;
        export { red_5 as red };
        let spin_5: number;
        export { spin_5 as spin };
        let pace_5: number;
        export { pace_5 as pace };
    }
    namespace error {
        let fold_6: number;
        export { fold_6 as fold };
        let chase_6: number;
        export { chase_6 as chase };
        let sweep_6: number;
        export { sweep_6 as sweep };
        let fine_6: number;
        export { fine_6 as fine };
        let swell_6: number;
        export { swell_6 as swell };
        let red_6: number;
        export { red_6 as red };
        let spin_6: number;
        export { spin_6 as spin };
        let pace_6: number;
        export { pace_6 as pace };
    }
}
export {};
