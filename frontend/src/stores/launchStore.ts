import { create } from "../lib/zustandShim";
import { launchApi } from "../api/launcherApi";
import type { CrashDiagnosis, LiveSession, PreflightCheck } from "../api/types";

export type LaunchPhase =
  | "idle"
  | "checking"
  | "preparing"
  | "downloading"
  | "launching"
  | "running"
  | "stopping"
  | "stopped"
  | "crashed";

export interface InstanceLaunchState {
  phase: LaunchPhase;
  sessionId: string | null;
  pid: number | null;
  exitCode: number | null;
  crashReason: string | null;
  crashDiagnosis: CrashDiagnosis | null;
  error: string | null;
  lastPreflight: PreflightCheck[] | null;
}

const idleState = (): InstanceLaunchState => ({
  phase: "idle",
  sessionId: null,
  pid: null,
  exitCode: null,
  crashReason: null,
  crashDiagnosis: null,
  error: null,
  lastPreflight: null,
});

interface LaunchStore {
  byInstance: Record<string, InstanceLaunchState>;
  get: (instanceId: string) => InstanceLaunchState;
  patch: (instanceId: string, partial: Partial<InstanceLaunchState>) => void;
  reset: (instanceId: string) => void;
  hydrate: (sessions: LiveSession[]) => void;
  onStarting: (instanceId: string, sessionId: string, pid: number | null) => void;
  onStarted: (instanceId: string, sessionId: string, pid: number | null) => void;
  onExit: (instanceId: string, sessionId: string, exitCode: number | null) => void;
  onCrash: (
    instanceId: string,
    sessionId: string,
    reason: string,
    exitCode?: number | null,
    diagnosis?: CrashDiagnosis | null,
  ) => void;
  noteDownloadActivity: () => void;
}

let launchStartAt = 0;
const launchTimeoutTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearLaunchTimeout(instanceId: string): void {
  const timer = launchTimeoutTimers.get(instanceId);
  if (timer) clearTimeout(timer);
  launchTimeoutTimers.delete(instanceId);
}

/** Reconcile a missing process event with the backend before allowing a retry. */
function armLaunchTimeout(instanceId: string, sessionId: string): void {
  clearLaunchTimeout(instanceId);
  launchTimeoutTimers.set(instanceId, setTimeout(async () => {
    launchTimeoutTimers.delete(instanceId);
    const current = () => launchStore.getState().get(instanceId);
    if (current().phase !== "launching" || current().sessionId !== sessionId) return;
    try {
      const { sessions } = await launchApi.liveSessions();
      if (current().phase !== "launching" || current().sessionId !== sessionId) return;
      const live = sessions.find((s) => s.sessionId === sessionId);
      if (live?.status === "running") {
        launchStore.getState().onStarted(instanceId, sessionId, live.pid);
      } else if (live) {
        armLaunchTimeout(instanceId, sessionId);
      } else {
        launchStore.getState().patch(instanceId, {
          phase: "stopped", sessionId: null, pid: null,
          error: "未收到游戏进程事件，请查看日志后重试。",
        });
      }
    } catch {
      // A disconnected backend is not evidence that the process stopped.
      if (current().phase === "launching" && current().sessionId === sessionId) {
        armLaunchTimeout(instanceId, sessionId);
      }
    }
  }, 90_000));
}

export const launchStore = create<LaunchStore>((set, getState) => ({
  byInstance: {},
  get: (instanceId) => getState().byInstance[instanceId] ?? idleState(),
  patch: (instanceId, partial) =>
    set((state) => {
      const current = state.byInstance[instanceId] ?? idleState();
      return {
        byInstance: {
          ...state.byInstance,
          [instanceId]: { ...current, ...partial },
        },
      };
    }),
  reset: (instanceId) =>
    set((state) => ({
      byInstance: { ...state.byInstance, [instanceId]: idleState() },
    })),
  hydrate: (sessions) =>
    set((state) => {
      const next = { ...state.byInstance };
      for (const s of sessions) {
        if (s.status !== "starting" && s.status !== "running") continue;
        const current = next[s.instanceId];
        // The list may be older than an event already applied for this session.
        if (current?.sessionId === s.sessionId && ["stopping", "stopped", "crashed"].includes(current.phase)) continue;
        next[s.instanceId] = {
          ...(current ?? idleState()),
          phase: s.status === "running" ? "running" : "launching",
          sessionId: s.sessionId,
          pid: s.pid,
        };
      }
      // Exit events are not replayed after a reconnect: settle sessions the
      // backend reports as ended or no longer knows. "launching" keeps its own
      // timeout because the process may not be registered yet.
      for (const [instanceId, current] of Object.entries(next)) {
        if (!current.sessionId || !["running", "stopping"].includes(current.phase)) continue;
        const session = sessions.find((s) => s.sessionId === current.sessionId);
        if (session && session.status !== "stopped" && session.status !== "crashed") continue;
        const crashed = session?.status === "crashed";
        next[instanceId] = {
          ...current,
          phase: crashed ? "crashed" : "stopped",
          exitCode: session?.exitCode ?? null,
          crashReason: crashed ? session.crashReason ?? null : null,
          crashDiagnosis: crashed ? session.diagnosis ?? null : null,
        };
      }
      return { byInstance: next };
    }),
  onStarting: (instanceId, sessionId, pid) => {
    const s = getState().get(instanceId);
    if (["preparing", "downloading", "launching", "checking"].includes(s.phase)) {
      getState().patch(instanceId, { phase: "launching", sessionId, pid });
      armLaunchTimeout(instanceId, sessionId);
    }
  },
  onStarted: (instanceId, sessionId, pid) => {
    getState().patch(instanceId, { phase: "running", sessionId, pid, crashReason: null, exitCode: null });
    clearLaunchTimeout(instanceId);
  },
  onExit: (instanceId, sessionId, exitCode) => {
    const s = getState().get(instanceId);
    if (s.sessionId !== sessionId) return;
    getState().patch(instanceId, { phase: "stopped", exitCode, error: null });
    clearLaunchTimeout(instanceId);
  },
  onCrash: (instanceId, sessionId, reason, exitCode, diagnosis) => {
    const s = getState().get(instanceId);
    if (s.sessionId !== sessionId) return;
    getState().patch(instanceId, {
      phase: "crashed",
      crashReason: reason,
      exitCode: exitCode ?? null,
      crashDiagnosis: diagnosis ?? null,
    });
    clearLaunchTimeout(instanceId);
  },
  noteDownloadActivity: () => {
    if (Date.now() - launchStartAt > 180_000) return;
    set((state) => {
      const next = { ...state.byInstance };
      for (const [id, s] of Object.entries(next)) {
        if (s.phase === "preparing") next[id] = { ...s, phase: "downloading" };
      }
      return { byInstance: next };
    });
  },
}));

export function markLaunchStart(): void {
  launchStartAt = Date.now();
}