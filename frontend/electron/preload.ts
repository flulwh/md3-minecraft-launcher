import { contextBridge, ipcRenderer } from "electron";

const api = {
  platform: process.platform,
  minimize: (): Promise<void> => ipcRenderer.invoke("window:minimize"),
  maximizeToggle: (): Promise<void> => ipcRenderer.invoke("window:maximizeToggle"),
  close: (): Promise<void> => ipcRenderer.invoke("window:close"),
  isMaximized: (): Promise<boolean> => ipcRenderer.invoke("window:isMaximized"),
  onMaximizedChange: (cb: (maximized: boolean) => void): (() => void) => {
    const listener = (_e: unknown, v: boolean): void => cb(v);
    ipcRenderer.on("window:maximized", listener);
    return () => ipcRenderer.removeListener("window:maximized", listener);
  },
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
  getApiToken: (): Promise<string | null> => ipcRenderer.invoke("launcher:apiToken"),
  apiBase: (): string => ipcRenderer.sendSync("launcher:apiBase") as string,
  checkUpdate: (): Promise<import("./app-update").DesktopUpdateInfo> => ipcRenderer.invoke("update:check"),
  downloadUpdate: (url: string, assetName: string | null): Promise<string> =>
    ipcRenderer.invoke("update:download", url, assetName),
  installUpdate: (filePath: string): Promise<void> => ipcRenderer.invoke("update:install", filePath),
  trimMemory: (): Promise<{ workingSetMb: number; privateMb: number; processes: number; gc: boolean }> =>
    ipcRenderer.invoke("memory:trim"),
  memorySnapshot: (): Promise<{ workingSetMb: number; privateMb: number; processes: number }> =>
    ipcRenderer.invoke("memory:snapshot"),
  onMemoryTrimmed: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on("memory:trimmed", listener);
    return () => ipcRenderer.removeListener("memory:trimmed", listener);
  },
  onUpdateProgress: (cb: (progress: { received: number; total: number | null; filePath: string | null }) => void): (() => void) => {
    const listener = (_e: unknown, progress: { received: number; total: number | null; filePath: string | null }): void => cb(progress);
    ipcRenderer.on("update:progress", listener);
    return () => ipcRenderer.removeListener("update:progress", listener);
  },
};

contextBridge.exposeInMainWorld("launcher", api);

export type LauncherApi = typeof api;
