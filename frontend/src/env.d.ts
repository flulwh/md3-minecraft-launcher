import type { LauncherApi } from "../electron/preload";

declare global {
  interface Window {
    launcher?: LauncherApi;
  }
}

declare module "canvaskit-wasm/bin/canvaskit.wasm?url" {
  const url: string;
  export default url;
}

export {};
