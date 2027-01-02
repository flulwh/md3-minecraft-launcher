import { contextBridge, ipcRenderer } from "electron";

function subscribe<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: unknown, value: T): void => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// The API port is fixed for the life of the main process.
let apiBase: string | undefined;
// Concurrent requests share one IPC round trip; the token itself is not cached.
let tokenRequest: Promise<string | null> | undefined;

const api = {
  platform: process.platform,
  minimize: (): Promise<void> => ipcRenderer.invoke("window:minimize"),
  maximizeToggle: (): Promise<void> => ipcRenderer.invoke("window:maximizeToggle"),
  close: (): Promise<void> => ipcRenderer.invoke("window:close"),
  setTheme: (mode: "light" | "dark" | "system"): Promise<void> => ipcRenderer.invoke("window:theme", mode),
  isMaximized: (): Promise<boolean> => ipcRenderer.invoke("window:isMaximized"),
  onMaximizedChange: (cb: (maximized: boolean) => void): (() => void) => subscribe("window:maximized", cb),
  openPath: (p: string): Promise<string> => ipcRenderer.invoke("shell:openPath", p),
  revealItem: (p: string): Promise<void> => ipcRenderer.invoke("shell:revealItem", p),
  pickImage: (): Promise<string | null> => ipcRenderer.invoke("dialog:pickImage"),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke("dialog:pickFolder"),
  pickJava: (): Promise<string | null> => ipcRenderer.invoke("dialog:pickJava"),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke("shell:openExternal", url),
  writeText: (text: string): Promise<void> => ipcRenderer.invoke("clipboard:writeText", text),
  enableTray: (): Promise<string> => ipcRenderer.invoke("desktop:tray"),
  rememberBounds: (): Promise<string> => ipcRenderer.invoke("desktop:rememberBounds"),
  createShortcut: (name: string, instanceId: string): Promise<string> =>
    ipcRenderer.invoke("desktop:shortcut", name, instanceId),
  /**
   * Local API token for direct backend requests from the packaged renderer.
   * Resolves to null outside Electron or when the backend has not created its
   * token yet (the Vite dev proxy injects the token itself in dev mode).
   */
  getApiToken: (): Promise<string | null> =>
    (tokenRequest ??= (ipcRenderer.invoke("launcher:apiToken") as Promise<string | null>).finally(() => {
      tokenRequest = undefined;
    })),
  apiBase: (): string => (apiBase ??= ipcRenderer.sendSync("launcher:apiBase") as string),
  checkUpdate: (): Promise<import("./app-update").DesktopUpdateInfo> => ipcRenderer.invoke("update:check"),
  downloadUpdate: (url: string, assetName: string | null): Promise<string> =>
    ipcRenderer.invoke("update:download", url, assetName),
  installUpdate: (filePath: string): Promise<void> => ipcRenderer.invoke("update:install", filePath),
  trimMemory: (): Promise<{ workingSetMb: number; privateMb: number; processes: number; gc: boolean }> =>
    ipcRenderer.invoke("memory:trim"),
  memorySnapshot: (): Promise<{ workingSetMb: number; privateMb: number; processes: number }> =>
    ipcRenderer.invoke("memory:snapshot"),
  onMemoryTrimmed: (cb: () => void): (() => void) => subscribe("memory:trimmed", () => cb()),
  onUpdateProgress: (cb: (progress: { received: number; total: number | null; filePath: string | null }) => void): (() => void) =>
    subscribe("update:progress", cb),
};

contextBridge.exposeInMainWorld("launcher", api);

export type LauncherApi = typeof api;
