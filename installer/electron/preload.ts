import { contextBridge, ipcRenderer } from "electron";

const api = {
  minimize: (): Promise<void> => ipcRenderer.invoke("setup:minimize"),
  close: (): Promise<void> => ipcRenderer.invoke("setup:close"),
  state: (): Promise<unknown> => ipcRenderer.invoke("setup:state"),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke("setup:pickFolder"),
  checkUpdate: (): Promise<unknown> => ipcRenderer.invoke("setup:checkUpdate"),
  downloadUpdate: (): Promise<string> => ipcRenderer.invoke("setup:downloadUpdate"),
  installUpdate: (filePath: string): Promise<void> => ipcRenderer.invoke("setup:installUpdate", filePath),
  install: (dest: string, desktopShortcut: boolean): Promise<void> => ipcRenderer.invoke("setup:install", dest, desktopShortcut),
  launch: (): Promise<void> => ipcRenderer.invoke("setup:launch"),
  onProgress: (cb: (progress: { phase: string; ratio: number; detail: string }) => void): (() => void) => {
    const listener = (_event: unknown, progress: { phase: string; ratio: number; detail: string }): void => cb(progress);
    ipcRenderer.on("setup:progress", listener);
    return () => ipcRenderer.removeListener("setup:progress", listener);
  },
};

contextBridge.exposeInMainWorld("setup", api);

export type SetupApi = typeof api;
