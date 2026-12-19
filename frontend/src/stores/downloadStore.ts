import { create } from "../lib/zustandShim";
import type { DownloadProgressData, DownloadTaskSnapshot } from "../api/types";

interface DownloadStore {
  overrides: Record<string, DownloadTaskSnapshot>;
  lastEventAt: number;
  applyInitial: (tasks: DownloadTaskSnapshot[]) => void;
  onProgress: (data: DownloadProgressData) => void;
  onProgressBatch: (list: DownloadProgressData[]) => void;
  onCompleted: (taskId: string) => void;
  onCompletedBatch: (taskIds: string[]) => void;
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
      if (list.length === 0) return state;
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
  onCompleted: (taskId) => set((state) => removeKeys(state, [taskId])),
  // A single batched completion frame can carry hundreds of asset tasks.
  // Remove them in one set() so the store copies the override map only once.
  onCompletedBatch: (taskIds) => set((state) => removeKeys(state, taskIds)),
  onFailed: (taskId) => set((state) => removeKeys(state, [taskId])),
}));

function removeKeys(
  state: Pick<DownloadStore, "overrides">,
  taskIds: string[],
): Pick<DownloadStore, "overrides"> {
  let next: Record<string, DownloadTaskSnapshot> | null = null;
  for (const taskId of taskIds) {
    if (!Object.prototype.hasOwnProperty.call(state.overrides, taskId)) continue;
    if (!next) next = { ...state.overrides };
    delete next[taskId];
  }
  return next ? { overrides: next } : state;
}