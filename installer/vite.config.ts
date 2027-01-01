import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import electron from "vite-plugin-electron/simple";
import path from "node:path";

export default defineConfig({
  base: "./",
  plugins: [
    solid(),
    electron({
      main: { entry: "electron/main.ts" },
      preload: { input: path.resolve(__dirname, "electron/preload.ts") },
    }),
  ],
  clearScreen: false,
  server: { host: "127.0.0.1", port: 5174, strictPort: true },
  build: { target: "chrome130", outDir: "dist" },
});
