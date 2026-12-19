import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import path from "node:path";

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    ...(process.env.VITE_WEB_ONLY ? [] : [electron({
      main: { entry: "electron/main.ts" },
      preload: { input: path.resolve(__dirname, "electron/preload.ts") },
    })]),
  ],
  clearScreen: false,
  server: {
    host: "0.0.0.0", port: 5173, strictPort: true, allowedHosts: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
      "/ws": { target: "ws://127.0.0.1:8787", ws: true },
    },
  },
  build: { target: "chrome130" },
});
