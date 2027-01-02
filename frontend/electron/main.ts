import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, session, shell, Tray } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { packagedApiBase, packagedApiPort, packagedTokenFile, startPackagedBackend, stopPackagedBackend, waitForBackendBoot, waitForPackagedBackend } from "./backend-host";
import { readDesktopMemory, startDesktopIdleTrim, trimDesktopMemory } from "./memory-trim";
import { checkDesktopUpdate, downloadDesktopUpdate, installDesktopUpdate } from "./app-update";
import { migrateLegacyShortcuts } from "./legacy-shortcuts";
import { readWindowTheme, saveWindowTheme, windowBackground } from "./window-theme";
import { createAfterStartup, createStartupLog, debounce } from "./startup";
import { instanceArg, instanceFromArgv, instanceHash, isAllowedExternalUrl, isInstanceId, shortcutFileName } from "./shell-links";

/**
 * Must run before app ready. The same main process serves `npm run dev`
 * and the packaged launcher, so both paths keep hardware compositing,
 * GPU raster, and WebGL on the system GPU.
 */
function enableDesktopGpu(): void {
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  app.commandLine.appendSwitch("enable-gpu-rasterization");
  app.commandLine.appendSwitch("enable-zero-copy");
  app.commandLine.appendSwitch("enable-accelerated-2d-canvas");
  app.commandLine.appendSwitch("enable-webgl");
  app.commandLine.appendSwitch("disable-software-rasterizer");
  if (process.platform === "win32") {
    app.commandLine.appendSwitch("use-angle", "d3d11");
  }
}

enableDesktopGpu();

const DEV_URL = app.isPackaged ? undefined : "http://127.0.0.1:5173";

/**
 * The backend rejects opaque `Origin: null` (file://) requests by default.
 * The packaged renderer therefore talks to the local API through this
 * main-process bridge: requests from our own window to the local API have
 * their `Origin` rewritten to this allow-listed origin, and the response's
 * `Access-Control-Allow-Origin` is rewritten to `*` so Chromium's CORS check
 * for the opaque file:// initiator passes (no credentials are used).
 */
const BRIDGE_ORIGIN = "http://127.0.0.1:5173";
function localApiPort(): string {
  return app.isPackaged ? String(packagedApiPort()) : "8787";
}
const API_TOKEN_HEADER = "x-launcher-token";
const API_TOKEN_FILENAME = ".api-token";
const LOCAL_API_URL_FILTER = {
  urls: ["http://127.0.0.1/*", "http://localhost/*", "ws://127.0.0.1/*", "ws://localhost/*"],
};

// ---------------------------------------------------------------------------
// Local API token (mirrors backend/src/services/api-token.ts)
// ---------------------------------------------------------------------------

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

function isBackendRoot(dir: string): boolean {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as { name?: unknown };
    return pkg.name === "minecraft-launcher-backend";
  } catch {
    return false;
  }
}

/** Same rootDir resolution as backend/src/config/env.ts: LAUNCHER_ROOT or the backend package dir. */
function resolveBackendRoot(): string {
  const override = process.env.LAUNCHER_ROOT?.trim();
  if (override) return path.resolve(override);
  for (const start of [process.cwd(), __dirname]) {
    const repoRoot = findUp(start, (dir) => fs.existsSync(path.join(dir, "backend", "package.json")));
    if (repoRoot) return path.join(repoRoot, "backend");
  }
  for (const start of [process.cwd(), __dirname]) {
    const backendRoot = findUp(start, isBackendRoot);
    if (backendRoot) return backendRoot;
  }
  return path.resolve(process.cwd(), "..", "backend");
}

function resolveTokenFile(): string {
  if (app.isPackaged) return packagedTokenFile();
  const backendRoot = resolveBackendRoot();
  const override = process.env.LAUNCHER_API_TOKEN_FILE?.trim();
  if (override) {
    return path.isAbsolute(override) ? path.normalize(override) : path.resolve(backendRoot, override);
  }
  const dataDir = process.env.DATA_DIR?.trim() || "./data";
  const resolvedDataDir = path.isAbsolute(dataDir) ? path.normalize(dataDir) : path.resolve(backendRoot, dataDir);
  return path.join(resolvedDataDir, API_TOKEN_FILENAME);
}

let cachedToken: { filePath: string; mtimeMs: number; token: string } | null = null;
let tokenMissingWarned = false;

/** Reads the local API token from LAUNCHER_API_TOKEN or the token file; never logs the value. */
function getApiToken(): string | null {
  const envToken = process.env.LAUNCHER_API_TOKEN?.trim();
  if (envToken) return envToken;

  const filePath = resolveTokenFile();
  try {
    const stat = fs.statSync(filePath);
    if (cachedToken && cachedToken.filePath === filePath && cachedToken.mtimeMs === stat.mtimeMs) {
      return cachedToken.token;
    }
    const token = fs.readFileSync(filePath, "utf8").trim();
    if (token.length > 0) {
      cachedToken = { filePath, mtimeMs: stat.mtimeMs, token };
      tokenMissingWarned = false;
      return token;
    }
  } catch {
    /* missing/unreadable: warn once below */
  }
  if (!tokenMissingWarned) {
    tokenMissingWarned = true;
    console.warn(
      `[launcher] Local API token not available. Expected LAUNCHER_API_TOKEN or token file: ${filePath}. ` +
        "Start the backend so it generates the token file; requests to the local API will fail with 401 until then.",
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Local API CORS/token bridge (packaged file:// renderer only)
// ---------------------------------------------------------------------------

interface BridgedRequest {
  allowPrivateNetwork: boolean;
}

const bridgedRequests = new Map<number, BridgedRequest>();
const appWindowContents = new Set<number>();

function findHeaderKey(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const lower = name.toLowerCase();
  return Object.keys(headers).find((key) => key.toLowerCase() === lower);
}

function isLocalApiUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "ws:") return false;
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") return false;
    return parsed.port === localApiPort();
  } catch {
    return false;
  }
}

function hasQueryToken(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).searchParams.has("token");
  } catch {
    return false;
  }
}

function installLocalApiBridge(): void {
  const apiSession = session.defaultSession;

  apiSession.webRequest.onBeforeSendHeaders(LOCAL_API_URL_FILTER, (details, callback) => {
    if (!isLocalApiUrl(details.url) || details.webContentsId === undefined || !appWindowContents.has(details.webContentsId)) {
      callback({ requestHeaders: details.requestHeaders });
      return;
    }

    const requestHeaders: Record<string, string> = details.requestHeaders;
    let changed = false;
    const isWebSocket = details.resourceType === "webSocket";
    const originKey = findHeaderKey(requestHeaders, "origin");
    const isOpaqueOrigin = originKey !== undefined && requestHeaders[originKey]?.trim().toLowerCase() === "null";

    if (isOpaqueOrigin && !isWebSocket) {
      requestHeaders[originKey] = BRIDGE_ORIGIN;
      const pnaKey = findHeaderKey(requestHeaders, "access-control-request-private-network");
      bridgedRequests.set(details.id, {
        allowPrivateNetwork: pnaKey !== undefined && requestHeaders[pnaKey]?.trim().toLowerCase() === "true",
      });
      changed = true;
    }

    // Renderer already sends the token, or carries it in the WebSocket query
    // string; only fill in a missing header so a fresher renderer token wins.
    const tokenKey = findHeaderKey(requestHeaders, API_TOKEN_HEADER);
    if (tokenKey === undefined && !hasQueryToken(details.url)) {
      const token = getApiToken();
      if (token !== null) {
        requestHeaders[API_TOKEN_HEADER] = token;
        changed = true;
      }
    }

    callback(changed ? { requestHeaders } : { requestHeaders: details.requestHeaders });
  });

  apiSession.webRequest.onHeadersReceived(LOCAL_API_URL_FILTER, (details, callback) => {
    const tracked = bridgedRequests.get(details.id);
    const responseHeaders = details.responseHeaders;
    if (!tracked || !responseHeaders) {
      callback({ responseHeaders });
      return;
    }
    let allowOriginKey = findHeaderKey(responseHeaders, "access-control-allow-origin");
    while (allowOriginKey !== undefined) {
      delete responseHeaders[allowOriginKey];
      allowOriginKey = findHeaderKey(responseHeaders, "access-control-allow-origin");
    }
    // Chromium validates the response against the opaque file:// initiator, so
    // only a wildcard ACAO passes (the API is called without credentials).
    responseHeaders["Access-Control-Allow-Origin"] = ["*"];
    if (tracked.allowPrivateNetwork) {
      responseHeaders["Access-Control-Allow-Private-Network"] = ["true"];
    }
    callback({ responseHeaders });
  });

  const release = (details: { id: number }): void => {
    bridgedRequests.delete(details.id);
  };
  apiSession.webRequest.onCompleted(LOCAL_API_URL_FILTER, release);
  apiSession.webRequest.onErrorOccurred(LOCAL_API_URL_FILTER, release);

  ipcMain.handle("launcher:apiToken", () => {
    const booting = waitForBackendBoot();
    return booting ? booting.then(getApiToken) : getApiToken();
  });
  ipcMain.on("launcher:apiBase", (event) => {
    event.returnValue = app.isPackaged ? packagedApiBase() : "";
  });
}

function themeFile(): string {
  return path.join(app.getPath("userData"), "window-theme.json");
}

function boundsFile(): string {
  return path.join(app.getPath("userData"), "window-bounds.json");
}

function readBounds(): { width: number; height: number; x?: number; y?: number } {
  try {
    const raw = JSON.parse(fs.readFileSync(boundsFile(), "utf8")) as { width?: number; height?: number; x?: number; y?: number };
    return {
      width: Math.max(960, raw.width ?? 1280),
      height: Math.max(640, raw.height ?? 820),
      ...(typeof raw.x === "number" ? { x: raw.x } : {}),
      ...(typeof raw.y === "number" ? { y: raw.y } : {}),
    };
  } catch {
    return { width: 1280, height: 820 };
  }
}

let tray: Tray | null = null;

function ensureTray(win: BrowserWindow): void {
  if (tray) return;
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip("flu");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示启动器", click: () => { win.show(); win.focus(); } },
    { label: "退出", click: () => app.quit() },
  ]));
  tray.on("click", () => { win.show(); win.focus(); });
}

let launchInstance = instanceFromArgv(process.argv);

function openInstance(win: BrowserWindow, id: string): void {
  const script = `window.location.hash = ${JSON.stringify(instanceHash(id))};`;
  const run = (): void => {
    if (!win.isDestroyed()) void win.webContents.executeJavaScript(script).catch(() => undefined);
  };
  if (win.webContents.isLoadingMainFrame()) win.webContents.once("did-finish-load", run);
  else run();
}

function createWindow(): BrowserWindow {
  const bounds = readBounds();
  const win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(bounds.x !== undefined ? { x: bounds.x } : {}),
    ...(bounds.y !== undefined ? { y: bounds.y } : {}),
    minWidth: 960,
    minHeight: 640,
    show: true,
    frame: false,
    backgroundColor: windowBackground(readWindowTheme(themeFile()), nativeTheme?.shouldUseDarkColors === true),
    titleBarStyle: "hidden",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
      offscreen: false,
    },
  });

  const webContentsId = win.webContents.id;
  appWindowContents.add(webContentsId);
  win.webContents.on("destroyed", () => appWindowContents.delete(webContentsId));

  // Keep the preload bridge (and the local API token it can request) confined
  // to our own UI; external links open in the system browser instead.
  const packagedIndexUrl = pathToFileURL(path.join(__dirname, "../dist/index.html")).toString();
  win.webContents.on("will-navigate", (event, url) => {
    const allowed = DEV_URL
      ? url.startsWith(DEV_URL)
      : url === packagedIndexUrl || url.startsWith(`${packagedIndexUrl}#`) || url.startsWith(`${packagedIndexUrl}?`);
    if (!allowed) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });

  win.once("ready-to-show", () => {
    if (!win.isVisible()) win.show();
  });
  win.on("maximize", () => win.webContents.send("window:maximized", true));
  win.on("unmaximize", () => win.webContents.send("window:maximized", false));
  const persistBounds = debounce(() => {
    if (win.isDestroyed() || win.isMaximized()) return;
    fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds()), "utf8");
  }, 400);
  win.on("resize", persistBounds.call);
  win.on("move", persistBounds.call);
  win.on("close", persistBounds.flush);

  if (!app.isPackaged) {
    win.webContents.on("console-message", (...args: unknown[]) => {
      const detail = args[1] as
        | { message?: string; sourceId?: string; lineNumber?: number }
        | undefined;
      const legacyMessage = args[2];
      const message =
        detail && typeof detail === "object" && "message" in detail
          ? `${detail.message} (${detail.sourceId ?? ""}:${detail.lineNumber ?? ""})`
          : String(legacyMessage ?? "");
      if (message.length > 0) console.log("[renderer]", message);
    });
  }

  const hash = launchInstance ? instanceHash(launchInstance) : "";
  launchInstance = null;
  void win.loadURL(`${DEV_URL ?? packagedIndexUrl}${hash}`);
  return win;
}

ipcMain.handle("window:theme", (e, mode: unknown) => {
  if (!appWindowContents.has(e.sender.id) || e.senderFrame !== e.sender.mainFrame) return;
  if (!saveWindowTheme(themeFile(), mode)) return;
  BrowserWindow.fromWebContents(e.sender)?.setBackgroundColor(windowBackground(mode, nativeTheme.shouldUseDarkColors));
});

ipcMain.handle("window:minimize", (e) => {
  BrowserWindow.fromWebContents(e.sender)?.minimize();
});

ipcMain.handle("window:maximizeToggle", (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (w.isMaximized()) w.unmaximize();
  else w.maximize();
});

ipcMain.handle("window:close", (e) => {
  BrowserWindow.fromWebContents(e.sender)?.close();
});

ipcMain.handle("window:isMaximized", (e) => {
  return BrowserWindow.fromWebContents(e.sender)?.isMaximized() ?? false;
});

ipcMain.handle("shell:openPath", (_e, p: string) => shell.openPath(p));
ipcMain.handle("shell:revealItem", (_e, p: string) => shell.showItemInFolder(p));
ipcMain.handle("dialog:pickImage", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const result = await dialog.showOpenDialog(win!, {
    title: "选择实例图标",
    properties: ["openFile"],
    filters: [
      { name: "图片", extensions: ["png", "jpg", "jpeg", "webp", "gif", "ico"] },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0]!;
});
ipcMain.handle("dialog:pickJava", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const result = await dialog.showOpenDialog(win!, {
    title: "选择 Java 可执行文件",
    properties: ["openFile"],
    filters: process.platform === "win32"
      ? [{ name: "Java", extensions: ["exe"] }]
      : [{ name: "Java", extensions: ["*"] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0]!;
});
ipcMain.handle("dialog:pickFolder", async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const result = await dialog.showOpenDialog(win!, {
    title: "选择游戏目录",
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0]!;
});
ipcMain.handle("shell:openExternal", (_e, url: string) => {
  if (isAllowedExternalUrl(url)) void shell.openExternal(url).catch(() => undefined);
});

ipcMain.handle("clipboard:writeText", (_e, text: string) => {
  clipboard.writeText(text);
});

ipcMain.handle("desktop:tray", (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return "没有可用窗口";
  ensureTray(win);
  return "托盘图标已启用";
});

ipcMain.handle("desktop:rememberBounds", (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return "没有可用窗口";
  fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds()), "utf8");
  return "窗口尺寸已记住";
});

function writeInstanceShortcut(file: string, instanceId: string): boolean {
  const flag = instanceArg(instanceId);
  return shell.writeShortcutLink(file, "create", {
    target: process.execPath,
    args: app.isPackaged ? flag : `"${app.getAppPath()}" ${flag}`,
    cwd: path.dirname(process.execPath),
    icon: process.execPath,
    iconIndex: 0,
  });
}

function readInstanceShortcut(file: string): string | null {
  try {
    const link = shell.readShortcutLink(file);
    if (link.target.toLowerCase() !== process.execPath.toLowerCase()) return null;
    return instanceFromArgv([link.args ?? ""]);
  } catch {
    return null;
  }
}

ipcMain.handle("desktop:shortcut", (_e, name: string, instanceId: string) => {
  if (!isInstanceId(instanceId)) throw new Error("实例编号无效");
  const file = path.join(app.getPath("desktop"), shortcutFileName(name));
  if (!writeInstanceShortcut(file, instanceId)) throw new Error("无法创建桌面快捷方式");
  return `已创建快捷方式 ${file}`;
});

/** Opens once the first frame is on screen; non-critical work waits for it. */
let afterStartup: Promise<void> = Promise.resolve();
ipcMain.handle("update:check", async () => {
  await afterStartup;
  return checkDesktopUpdate();
});
ipcMain.handle("update:download", async (event, url: string, assetName: string | null) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  return downloadDesktopUpdate(url, assetName, (progress) => {
    win?.webContents.send("update:progress", progress);
  });
});
ipcMain.handle("update:install", (_e, filePath: string) => installDesktopUpdate(filePath));
ipcMain.handle("memory:snapshot", () => readDesktopMemory());
ipcMain.handle("memory:trim", () => trimDesktopMemory());

app.setName("flu");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (quitState !== "idle") return;
    const id = instanceFromArgv(argv);
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) {
      if (id) launchInstance = id;
      return;
    }
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (id) openInstance(win, id);
  });

  const logStartup = createStartupLog(() => path.join(app.getPath("userData"), "startup.log"));
  app.whenReady().then(() => {
    const startedAt = Date.now();
    // Boot the backend alongside window creation. The renderer retries until
    // the local API answers, so a slow backend boot never delays the first frame.
    const backendStarted = app.isPackaged ? startPackagedBackend() : null;
    backendStarted?.then(
      () => logStartup(`backend-spawned ${Date.now() - startedAt}ms`),
      () => undefined,
    );
    installLocalApiBridge();
    const win = createWindow();
    logStartup(`window-created ${Date.now() - startedAt}ms`);
    afterStartup = createAfterStartup(win);

    const writeGpuStatus = (): void => {
      const gpu = app.getGPUFeatureStatus();
      logStartup(`gpu hardware=${app.isHardwareAccelerationEnabled() ? "on" : "off"} compositing=${gpu.gpu_compositing} raster=${gpu.rasterization} webgl=${gpu.webgl} webgl2=${gpu.webgl2}`);
    };
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });

    void afterStartup.then(() => {
      if (quitState !== "idle") return;
      writeGpuStatus();
      startDesktopIdleTrim(() => {
        for (const target of BrowserWindow.getAllWindows()) {
          if (!target.isDestroyed()) target.webContents.send("memory:trimmed");
        }
      });
      if (app.isPackaged && process.platform === "win32") {
        try {
          migrateLegacyShortcuts(app.getPath("desktop"), path.basename(process.execPath), {
            write: writeInstanceShortcut,
            read: readInstanceShortcut,
          });
        } catch {
          /* shortcut migration must never block startup */
        }
      }
    });

    if (!backendStarted) return;
    void backendStarted
      .then(async () => {
        await waitForPackagedBackend();
        logStartup(`backend-ready ${Date.now() - startedAt}ms`);
      })
      .catch((err) => {
        dialog.showErrorBox("flu 启动失败", err instanceof Error ? err.message : String(err));
        app.quit();
      });
  });
}

let quitState: "idle" | "stopping" | "done" = "idle";

app.on("before-quit", (event) => {
  if (!gotLock || !app.isPackaged || quitState === "done") return;
  event.preventDefault();
  if (quitState === "stopping") return;
  quitState = "stopping";
  for (const win of BrowserWindow.getAllWindows()) win.hide();
  void stopPackagedBackend()
    .catch(() => undefined)
    .finally(() => {
      quitState = "done";
      app.quit();
    });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
