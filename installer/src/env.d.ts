import type { SetupApi } from "../electron/preload";

declare global {
  interface Window {
    setup?: SetupApi;
  }
}

export {};
