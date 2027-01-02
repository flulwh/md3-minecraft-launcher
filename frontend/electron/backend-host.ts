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

async function pickPort(): Promise<number> {
  const ports = Array.from({ length: 20 }, (_, index) => DEFAULT_PORT + index);
  const available = await Promise.all(ports.map(async (port) => ((await canListen(port)) ? port : 0)));
  const port = available.find((value) => value > 0);
  if (port) return port;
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
 * Starts the bundled API for the installed desktop app.
 * A development backend already sitting on 8787 is left alone; the installed
 * app then binds the next free port and keeps its own token file.
 */
export async function startPackagedBackend(): Promise<void> {
  if (!app.isPackaged) return;

  const existingToken = readToken();
  if (existingToken && (await requestStatus(DEFAULT_PORT, "/api/v1/settings", existingToken)) === 200) {
    apiPort = DEFAULT_PORT;
    return;
  }

  apiPort = await pickPort();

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

  child = spawn(process.execPath, [serverJs], {
    cwd: backendRoot,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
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
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  child.on("exit", (code) => {
    log.write(`backend exited ${code ?? "null"}\n`);
    log.end();
    child = null;
  });

  readyWait = (async () => {
    const ready = await waitFor(async () => (await requestStatus(apiPort, "/api/v1/health")) === 200, 25_000);
    if (!ready) {
      stopPackagedBackend();
      throw new Error(`后端启动超时。日志：${logFile}`);
    }
    const tokenReady = await waitFor(() => readToken() !== null, 5_000);
    if (!tokenReady) {
      stopPackagedBackend();
      throw new Error(`后端已启动，但没有写出接口令牌。日志：${logFile}`);
    }
  })();
}

/** Resolves after the spawned API answers, or immediately when an existing backend was reused. */
export async function waitForPackagedBackend(): Promise<void> {
  if (readyWait) await readyWait;
}

export function stopPackagedBackend(): void {
  if (!child || child.killed) return;
  const pid = child.pid;
  child.stdout?.removeAllListeners();
  child.stderr?.removeAllListeners();
  child.removeAllListeners("exit");
  child.kill();
  if (pid && process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
  }
  child = null;
}
