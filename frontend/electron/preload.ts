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
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke("shell:openExternal", url),
  writeText: (text: string): Promise<void> => ipcRenderer.invoke("clipboard:writeText", text),
  /**
   * Local API token for direct backend requests from the packaged renderer.
   * Resolves to null outside Electron or when the backend has not created its
   * token yet (the Vite dev proxy injects the token itself in dev mode).
   */
  getApiToken: (): Promise<string | null> => ipcRenderer.invoke("launcher:apiToken"),
};

contextBridge.exposeInMainWorld("launcher", api);

export type LauncherApi = typeof api;
