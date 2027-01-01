import { create } from "../lib/zustandShim";
import type { MinecraftLogData } from "../api/types";
import { LOG_BUFFER_LIMIT } from "../theme/tokens";

export interface LogLine {
  level: string;
  message: string;
  at: number;
}

interface LogStore {
  lines: Record<string, LogLine[]>;
  append: (instanceId: string, data: MinecraftLogData) => void;
  /** Append a whole batch with a single store update (one array copy + trim). */
  appendMany: (instanceId: string, items: MinecraftLogData[]) => void;
  clear: (instanceId: string) => void;
  /** Remove the instance's key entirely (e.g. after the instance is deleted). */
  remove: (instanceId: string) => void;
}

const trim = (arr: LogLine[]): LogLine[] =>
  arr.length > LOG_BUFFER_LIMIT ? arr.slice(arr.length - LOG_BUFFER_LIMIT) : arr;

export const logStore = create<LogStore>((set) => ({
  lines: {},
  appendMany: (instanceId, items) =>
    set((state) => {
      if (items.length === 0) return state;
      const at = Date.now();
      const added: LogLine[] = items.map((d) => ({ level: d.level, message: d.message, at }));
      return {
        lines: {
          ...state.lines,
          [instanceId]: trim([...(state.lines[instanceId] ?? []), ...added]),
        },
      };
    }),
  append: (instanceId, data) => logStore.getState().appendMany(instanceId, [data]),
  clear: (instanceId) =>
    set((state) => ({ lines: { ...state.lines, [instanceId]: [] } })),
  remove: (instanceId) =>
    set((state) => {
      if (!(instanceId in state.lines)) return state;
      const { [instanceId]: _removed, ...rest } = state.lines;
      return { lines: rest };
    }),
}));
