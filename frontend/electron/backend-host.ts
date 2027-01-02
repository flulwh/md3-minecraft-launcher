import { app } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

const DEFAULT_PORT = 8787;

let child: ChildProcess | null = null;
let apiPort = DEFAULT_PORT;
let readyWait: Promise<void> | null = null;
let stopping: Promise<void> | null = null;
let quitRequested = false;
let booting: Promise<void> | null = null;

/** Longest a renderer token request is held while the backend boots. */
const TOKEN_HOLD_MS = 6000;
/** Printed by backend/src/server.ts right after it starts listening. */
const READY_LOG_MARKER = "Launcher API ready";

/** Longer than the backend's own 4 s shutdown deadline. */
const GRACEFUL_STOP_MS = 5000;

export function packagedDataRoot(): string {
  return path.join(app.getPath("userData"), "data");
}

export function packagedBackendRoot(): string {
  return path.join(process.resourcesPath, "backend");
}

export function packagedTokenFile(): string {
  return path.join(packagedDataRoot(), ".api-token");
}

export function packagedApiPort(): number {
  return apiPort;
}

export function packagedApiBase(): string {
  return `http://127.0.0.1:${apiPort}`;
}

function readToken(): string | null {
  try {
    const token = fs.readFileSync(packagedTokenFile(), "utf8").trim();
    return token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

function requestStatus(port: number, pathname: string, token?: string | null): Promise<number> {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: "127.0.0.1",
        port,
        path: pathname,
        headers: token ? { "x-launcher-token": token } : {},
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("error", () => resolve(0));
    req.setTimeout(250, () => {
      req.destroy();
      resolve(0);
    });
  });
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}

async function pickPortFrom(first: number): Promise<number> {
  for (let port = first; port < DEFAULT_PORT + 20; port++) {
    if (await canListen(port)) return port;
  }
  throw new Error("没有可用的本地服务端口");
}

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return false;
}

/**
 * Probes health as soon as the backend logs that it is listening. The fallback
 * poll backs off so a slow boot does not flood the port with connections.
 */
function waitForHealth(proc: ChildProcess, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    let delay = 40;
    let timer: NodeJS.Timeout | undefined;
    let probing = false;
    let again = false;
    let settled = false;
    let tail = "";

    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.stdout?.off("data", onData);
      resolve(ok);
    };
    const probe = async (): Promise<void> => {
      if (settled) return;
      if (probing) {
        again = true;
        return;
      }
      clearTimeout(timer);
      probing = true;
      const ok = quitRequested || (await requestStatus(port, "/api/v1/health")) === 200;
      probing = false;
      if (ok) return finish(true);
      if (Date.now() >= deadline) return finish(false);
      const wait = again ? 0 : delay;
      again = false;
      delay = Math.min(delay * 1.5, 250);
      timer = setTimeout(() => void probe(), wait);
    };
    const onData = (chunk: Buffer | string): void => {
      tail = (tail + chunk.toString()).slice(-4096);
      if (!tail.includes(READY_LOG_MARKER)) return;
      proc.stdout?.off("data", onData);
      delay = 30;
      void probe();
    };
    proc.stdout?.on("data", onData);
    timer = setTimeout(() => void probe(), delay);
  });
}

/**
 * Starts the bundled API for the installed desktop app.
 * A development backend already sitting on 8787 is left alone; the installed
 * app then binds the next free port and keeps its own token file.
 */
export function startPackagedBackend(): Promise<void> {
  if (!app.isPackaged) return Promise.resolve();
  const started = spawnPackagedBackend();
  const settled = started.then(() => readyWait ?? undefined).catch(() => undefined);
  const hold = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, TOKEN_HOLD_MS);
    timer.unref?.();
    void settled.then(() => {
      clearTimeout(timer);
      resolve();
    });
  }).then(() => {
    booting = null;
  });
  booting = hold;
  return started;
}

/** Resolves once the booting backend answers (bounded), so the renderer need not poll for its token. */
export function waitForBackendBoot(): Promise<void> | null {
  return booting;
}

async function spawnPackagedBackend(): Promise<void> {
  if (await canListen(DEFAULT_PORT)) {
    apiPort = DEFAULT_PORT;
  } else {
    const existingToken = readToken();
    if (existingToken && (await requestStatus(DEFAULT_PORT, "/api/v1/settings", existingToken)) === 200) {
      apiPort = DEFAULT_PORT;
      return;
    }
    apiPort = await pickPortFrom(DEFAULT_PORT + 1);
  }
  if (quitRequested) return;

  const backendRoot = packagedBackendRoot();
  const serverJs = path.join(backendRoot, "dist", "server.js");
  if (!fs.existsSync(serverJs)) {
    throw new Error(`找不到后端程序：${serverJs}`);
  }

  const dataRoot = packagedDataRoot();
  const userRoot = app.getPath("userData");
  fs.mkdirSync(dataRoot, { recursive: true });
  const logFile = path.join(userRoot, "backend-host.log");
  const log = fs.createWriteStream(logFile, { flags: "a" });
  log.write(`starting backend on ${apiPort}\n`);

  const spawned = spawn(process.execPath, [serverJs], {
    cwd: backendRoot,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      LAUNCHER_HOST_STDIN: "1",
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      NODE_OPTIONS: [process.env.NODE_OPTIONS, "--expose-gc"].filter(Boolean).join(" "),
      LAUNCHER_ROOT: backendRoot,
      LAUNCHER_VERSION: app.getVersion(),
      HOST: "127.0.0.1",
      PORT: String(apiPort),
      DATA_DIR: dataRoot,
      INSTANCES_DIR: path.join(userRoot, "instances"),
      DOWNLOADS_DIR: path.join(userRoot, "downloads"),
      DATABASE_URL: `file:${path.join(dataRoot, "launcher.db").replace(/\\/g, "/")}`,
    },
  });
  child = spawned;
  spawned.stdin?.on("error", () => undefined);
  spawned.stdout?.pipe(log);
  spawned.stderr?.pipe(log);
  spawned.on("exit", (code) => {
    log.write(`backend exited ${code ?? "null"}\n`);
    log.end();
    child = null;
  });

  readyWait = (async () => {
    const ready = await waitForHealth(spawned, apiPort, 25_000);
    if (quitRequested) return;
    if (!ready) {
      await stopPackagedBackend();
      throw new Error(`后端启动超时。日志：${logFile}`);
    }
    const tokenReady = await waitFor(() => readToken() !== null, 5_000);
    if (!tokenReady) {
      await stopPackagedBackend();
      throw new Error(`后端已启动，但没有写出接口令牌。日志：${logFile}`);
    }
  })();
}

/** Resolves after the spawned API answers, or immediately when an existing backend was reused. */
export async function waitForPackagedBackend(): Promise<void> {
  if (readyWait) await readyWait;
}

function hasExited(proc: ChildProcess): boolean {
  return proc.pid === undefined || proc.exitCode !== null || proc.signalCode !== null;
}

function waitForExit(proc: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (hasExited(proc)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (exited: boolean): void => {
      clearTimeout(timer);
      proc.off("exit", onExit);
      resolve(exited);
    };
    const onExit = (): void => done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    proc.once("exit", onExit);
  });
}

async function forceStop(proc: ChildProcess): Promise<void> {
  if (hasExited(proc)) return;
  if (process.platform === "win32") {
    // Kill the tree while the parent still exists; afterwards taskkill cannot find its children.
    await new Promise<void>((resolve) => {
      const killer = spawn("taskkill", ["/pid", String(proc.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      const timer = setTimeout(resolve, 3000);
      const done = (): void => {
        clearTimeout(timer);
        resolve();
      };
      killer.once("error", done);
      killer.once("exit", done);
    });
  }
  if (!hasExited(proc)) proc.kill("SIGKILL");
  await waitForExit(proc, 1000);
}

/** Asks the backend to clean up by closing its stdin, then force-kills it if it lingers. */
export function stopPackagedBackend(graceMs = GRACEFUL_STOP_MS): Promise<void> {
  quitRequested = true;
  if (stopping) return stopping;
  const proc = child;
  if (!proc || hasExited(proc)) return Promise.resolve();
  stopping = (async () => {
    const exited = waitForExit(proc, graceMs);
    proc.stdin?.end();
    if (!(await exited)) await forceStop(proc);
    child = null;
  })();
  return stopping;
}
