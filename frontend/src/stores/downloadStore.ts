import { create } from "zustand";
import type { DownloadProgressData, DownloadTaskSnapshot } from "../api/types";

interface DownloadStore {
  overrides: Record<string, DownloadTaskSnapshot>;
  lastEventAt: number;
  applyInitial: (tasks: DownloadTaskSnapshot[]) => void;
  onProgress: (data: DownloadProgressData) => void;
  onProgressBatch: (list: DownloadProgressData[]) => void;
  onCompleted: (taskId: string) => void;
  onFailed: (taskId: string, error?: string) => void;
}

export const downloadStore = create<DownloadStore>((set) => ({
  overrides: {},
  lastEventAt: 0,
  applyInitial: (tasks) => {
    set((state) => {
      const active = new Set(tasks.filter((t) => t.status === "downloading").map((t) => t.taskId));
      const next = { ...state.overrides };
      for (const taskId of Object.keys(next)) {
        if (!active.has(taskId)) delete next[taskId];
      }
      return { overrides: next };
    });
  },
  onProgress: (data) => downloadStore.getState().onProgressBatch([data]),
  onProgressBatch: (list) =>
    set((state) => {
      const overrides = { ...state.overrides };
      for (const data of list) {
        const prev = overrides[data.taskId];
        overrides[data.taskId] = {
          taskId: data.taskId,
          kind: data.kind as DownloadTaskSnapshot["kind"],
          dest: prev?.dest ?? data.taskId,
          status: "downloading",
          receivedBytes: data.receivedBytes,
          totalBytes: data.totalBytes,
          progressPct: data.progressPct,
          speedBps: data.speedBps,
          etaSec: data.etaSec,
        };
      }
      return { lastEventAt: Date.now(), overrides };
    }),
  onCompleted: (taskId) => set((state) => removeKey(state, taskId)),
  onFailed: (taskId) => set((state) => removeKey(state, taskId)),
}));

function removeKey(
  state: Pick<DownloadStore, "overrides">,
  taskId: string,
): Pick<DownloadStore, "overrides"> {
  const next = { ...state.overrides };
  delete next[taskId];
  return { overrides: next };
}
