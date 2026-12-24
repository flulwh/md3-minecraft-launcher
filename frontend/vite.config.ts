import { defineConfig, loadEnv, type ProxyOptions } from "vite";
import solid from "vite-plugin-solid";
import react from "@vitejs/plugin-react";
import electron from "vite-plugin-electron/simple";
import fs from "node:fs";
import path from "node:path";

const API_TOKEN_HEADER = "x-launcher-token";

/** Walks up from `start` looking for a directory that satisfies `match`. */
function findUp(start: string, match: (dir: string) => boolean): string | null {
  let dir = path.resolve(start);
  for (let depth = 0; depth < 8; depth++) {
    if (match(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/**
 * Resolves the backend project root the same way backend/src/config/env.ts does:
 * LAUNCHER_ROOT (used as-is) or the directory containing backend/package.json.
 */
function resolveBackendRoot(env: Record<string, string | undefined>, frontendRoot: string): string {
  const override = env.LAUNCHER_ROOT?.trim();
  if (override) return path.resolve(frontendRoot, override);
  const repoRoot =
    findUp(frontendRoot, (dir) => fs.existsSync(path.join(dir, "backend", "package.json"))) ??
    path.resolve(frontendRoot, "..");
  return path.join(repoRoot, "backend");
}

/**
 * Resolves the backend token location exactly like backend/src/services/api-token.ts:
 * LAUNCHER_API_TOKEN_FILE (absolute, or relative to the backend root) or
 * <backendRoot>/<DATA_DIR>/.api-token (default backend/data/.api-token).
 */
function resolveBackendTokenFile(env: Record<string, string | undefined>, frontendRoot: string): string {
  const backendRoot = resolveBackendRoot(env, frontendRoot);
  const override = env.LAUNCHER_API_TOKEN_FILE?.trim();
  if (override) {
    return path.isAbsolute(override) ? path.normalize(override) : path.resolve(backendRoot, override);
  }
  const dataDir = env.DATA_DIR?.trim() || "./data";
  const resolvedDataDir = path.isAbsolute(dataDir) ? path.normalize(dataDir) : path.resolve(backendRoot, dataDir);
  return path.join(resolvedDataDir, ".api-token");
}

/**
 * Token injection for the Vite dev proxy. The token stays on the Vite side
 * (never bundled into client JS or exposed to LAN browsers); it is read from
 * LAUNCHER_API_TOKEN, LAUNCHER_API_TOKEN_FILE or the backend's `.api-token`
 * file on every request so regenerated tokens are picked up without a restart.
 */
function createTokenInjector(env: Record<string, string | undefined>, frontendRoot: string) {
  const tokenFile = resolveBackendTokenFile(env, frontendRoot);
  const envToken = env.LAUNCHER_API_TOKEN?.trim();
  let warned = false;

  function readToken(): string | null {
    if (envToken) return envToken;
    try {
      const value = fs.readFileSync(tokenFile, "utf8").trim();
      return value.length > 0 ? value : null;
    } catch {
      return null;
    }
  }

  return function injectToken(proxyReq: { setHeader: (name: string, value: string) => unknown }): void {
    const token = readToken();
    if (!token) {
      if (!warned) {
        warned = true;
        console.warn(
          `[launcher-api] Local API token not found. Expected LAUNCHER_API_TOKEN or token file: ${tokenFile}\n` +
            "[launcher-api] Start the backend first so it generates the token file, then reload the page; " +
            "API requests will fail with 401 until a token is available.",
        );
      }
      return;
    }
    proxyReq.setHeader(API_TOKEN_HEADER, token);
  };
}

/** React (Fabric Kit) sources: only the verbatim registry components under components/fabricui. */
const FABRIC_REACT_RE = /[\\/]components[\\/]fabricui[\\/].*\.tsx$/;

export default defineConfig(({ mode }) => {
  const frontendRoot = __dirname;
  // PROJECT-LEVEL: read LAUNCHER_* / DATA_DIR from frontend/.env* as well as process.env.
  const env = loadEnv(mode, frontendRoot, "");
  const injectToken = createTokenInjector(env, frontendRoot);

  const proxyOptions: ProxyOptions = {
    target: "http://127.0.0.1:8787",
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on("proxyReq", (proxyReq) => injectToken(proxyReq));
    },
  };
  const wsProxyOptions: ProxyOptions = {
    target: "ws://127.0.0.1:8787",
    ws: true,
    configure: (proxy) => {
      proxy.on("proxyReqWs", (proxyReq) => injectToken(proxyReq));
    },
  };

  return {
    base: "./",
    plugins: [
      // Two JSX runtimes: the app is SolidJS, while Fabric Kit components
      // (src/components/fabricui) are copied verbatim from the upstream React
      // registry and run on React 19. Keep the two sets of files strictly apart.
      solid({ exclude: [FABRIC_REACT_RE] }),
      react({ include: FABRIC_REACT_RE }),
      ...(process.env.VITE_WEB_ONLY ? [] : [electron({
        main: { entry: "electron/main.ts" },
        preload: { input: path.resolve(__dirname, "electron/preload.ts") },
      })]),
    ],
    clearScreen: false,
    server: {
      host: "0.0.0.0", port: 5173, strictPort: true, allowedHosts: true,
      proxy: {
        "/api": proxyOptions,
        "/ws": wsProxyOptions,
        "/covers": { target: "http://127.0.0.1:8787", changeOrigin: true },
      },
    },
    build: { target: "chrome130" },
  };
});
