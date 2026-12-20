import { create } from "../lib/zustandShim";
import type { InstallationSnapshot } from "../api/types";

interface InstallStore {
  /** Live install snapshots, keyed by instance id. */
  active: Record<string, InstallationSnapshot>;
  /** Latest server timestamp survives clear() to reject delayed reconnect responses. */
  latestByInstance: Record<string, { updatedAt: number; phase: InstallationSnapshot["phase"] }>;
  update: (snap: InstallationSnapshot) => void;
  clear: (instanceId: string) => void;
}

export const installStore = create<InstallStore>((set) => ({
  active: {},
  latestByInstance: {},
  update: (snap) =>
    set((state) => {
      const previous = state.latestByInstance[snap.instanceId];
      const previousIsTerminal = previous && ["READY", "FAILED", "CANCELLED"].includes(previous.phase);
      const nextIsTerminal = ["READY", "FAILED", "CANCELLED"].includes(snap.phase);
      if (previous && (snap.updatedAt < previous.updatedAt ||
        (snap.updatedAt === previous.updatedAt && previousIsTerminal && !nextIsTerminal))) {
        return state;
      }
      return {
        active: { ...state.active, [snap.instanceId]: snap },
        latestByInstance: {
          ...state.latestByInstance,
          [snap.instanceId]: { updatedAt: snap.updatedAt, phase: snap.phase },
        },
      };
    }),
  clear: (instanceId) =>
    set((state) => {
      const next = { ...state.active };
      delete next[instanceId];
      return { active: next };
    }),
}));
