import type { QueryClient } from "@tanstack/solid-query";
import { ApiError } from "../api/http";
import { launchApi } from "../api/launcherApi";
import type { PreflightCheck, PublicAccount } from "../api/types";
import { qk } from "../hooks/queries";
import { bindQueryCache } from "./queryCache";
import { launchStore, markLaunchStart } from "../stores/launchStore";
import { toastStore } from "../stores/toastStore";
import { uiStore } from "../stores/uiStore";

interface ActionDeps {
  qc: QueryClient;
  navigate: (path: string) => void;
}

let deps: ActionDeps | null = null;

export function bindActions(d: ActionDeps): void {
  deps = d;
  bindQueryCache(d.qc);
}

function getDeps(): ActionDeps | null {
  return deps;
}

/**
 * Resolves the account that will be used to launch `instanceId`.
 * Priority: the instance's pinned `preferredAccountId` → the global current
 * account → the first online (yggdrasil) account → the first account.
 */
export function resolveAccount(instanceId?: string): PublicAccount | null {
  const d = getDeps();
  if (!d) return null;
  const accounts = d.qc.getQueryData<PublicAccount[]>(qk.accounts);
  if (!accounts || accounts.length === 0) return null;
  if (instanceId) {
    const instances = d.qc.getQueryData<{ id: string; preferredAccountId: string | null }[]>(qk.instances);
    const pinned = instances?.find((i) => i.id === instanceId)?.preferredAccountId;
    if (pinned) {
      const pinnedAccount = accounts.find((a) => a.id === pinned);
      if (pinnedAccount) return pinnedAccount;
    }
  }
  const preferred = uiStore.getState().currentAccountId;
  return (
    accounts.find((a) => a.id === preferred) ??
    accounts.find((a) => a.type === "microsoft" || a.type === "yggdrasil") ??
    accounts[0] ??
    null
  );
}

/** Failed checks carried by a PREFLIGHT_FAILED response (`details.checks`). */
function failedPreflightChecks(err: unknown): PreflightCheck[] | null {
  if (!(err instanceof ApiError) || err.code !== "PREFLIGHT_FAILED") return null;
  const checks = err.details?.checks;
  if (!Array.isArray(checks)) return null;
  const failed = checks.filter(
    (check): check is PreflightCheck => typeof (check as PreflightCheck | null)?.name === "string",
  );
  return failed.length > 0 ? failed : null;
}

/** Readable launch/preview error; names the failed preflight checks when present. */
export function launchErrorMessage(err: unknown, fallback: string): string {
  const checks = failedPreflightChecks(err);
  if (checks) {
    return `启动预检未通过：${checks.map((check) => (check.detail ? `${check.name}（${check.detail}）` : check.name)).join("；")}`;
  }
  return err instanceof Error ? err.message : fallback;
}

export async function startLaunch(
  instanceId: string,
  quickPlay?: { world?: string; server?: string } | undefined,
): Promise<boolean> {
  const account = resolveAccount(instanceId);
  const d = getDeps();
  if (!account || !d) {
    toastStore.getState().push("请先添加一个账户再启动游戏", "warning");
    d?.navigate("/accounts");
    return false;
  }
  const s = launchStore.getState().get(instanceId);
  if (!["idle", "stopped", "crashed"].includes(s.phase)) return false;

  markLaunchStart();
  launchStore.getState().patch(instanceId, {
    phase: "preparing",
    sessionId: null,
    pid: null,
    error: null,
    crashReason: null,
    crashDiagnosis: null,
    exitCode: null,
  });
  try {
    const res = await launchApi.launch({
      instanceId,
      accountId: account.id,
      ...(quickPlay !== undefined ? { quickPlay } : {}),
    });
    // WebSocket events may arrive before the HTTP response. Never move an
    // already running or exited session back to "launching".
    const current = launchStore.getState().get(instanceId);
    if (["preparing", "downloading", "launching"].includes(current.phase)) {
      launchStore.getState().patch(instanceId, {
        sessionId: res.sessionId,
        pid: res.pid ?? null,
        lastPreflight: res.preflight.checks,
        phase: "launching",
      });
      if (res.sessionId) {
        launchStore.getState().onStarting(instanceId, res.sessionId, res.pid ?? null);
      }
    } else {
      launchStore.getState().patch(instanceId, { lastPreflight: res.preflight.checks });
    }
    if (!res.sessionId && res.preflight.success) {
      setTimeout(() => {
        const cur = launchStore.getState().get(instanceId);
        if (!cur.sessionId && ["launching", "preparing", "downloading"].includes(cur.phase)) {
          launchStore.getState().patch(instanceId, { phase: "stopped" });
        }
      }, 1500);
    }
    return true;
  } catch (err) {
    const checks = failedPreflightChecks(err);
    launchStore.getState().patch(instanceId, {
      phase: "crashed",
      crashReason: launchErrorMessage(err, "启动失败"),
      ...(checks ? { lastPreflight: checks } : {}),
    });
    return false;
  }
}

/** When a graceful stop was requested per instance (for the "停止中…" countdown). */
const stopStartTimes = new Map<string, number>();

/**
 * The backend answers 200 with `stopped/killed: false` when it had nothing to
 * stop. No exit event will follow, so read the real session state instead of
 * leaving the button on "正在停止".
 */
async function reconcileRefusedStop(instanceId: string, sessionId: string): Promise<void> {
  stopStartTimes.delete(instanceId);
  const { sessions } = await launchApi.liveSessions();
  launchStore.getState().hydrate(sessions);
  const cur = launchStore.getState().get(instanceId);
  const live = sessions.find((s) => s.sessionId === sessionId);
  if (cur.sessionId === sessionId && cur.phase === "stopping" && live?.status !== "stopping") {
    launchStore.getState().patch(instanceId, { phase: "running" });
  }
}

export function stopSession(instanceId: string): Promise<void> {
  const s = launchStore.getState().get(instanceId);
  const sessionId = s.sessionId;
  if (!sessionId || !["running", "launching"].includes(s.phase)) return Promise.resolve();
  stopStartTimes.set(instanceId, Date.now());
  launchStore.getState().patch(instanceId, { phase: "stopping" });
  return launchApi
    .stop(sessionId)
    .then((res) => (res.stopped ? undefined : reconcileRefusedStop(instanceId, sessionId)))
    .catch(() => {
      stopStartTimes.delete(instanceId);
      const cur = launchStore.getState().get(instanceId);
      if (cur.phase === "stopping") launchStore.getState().patch(instanceId, { phase: "running" });
    });
}

/** Milliseconds elapsed since the user requested a graceful stop (0 if none). */
export function stopElapsedMs(instanceId: string): number {
  const t = stopStartTimes.get(instanceId);
  return t === undefined ? 0 : Date.now() - t;
}

/** Force-terminates the process immediately instead of waiting for graceful exit. */
export async function forceStopSession(instanceId: string): Promise<void> {
  const s = launchStore.getState().get(instanceId);
  if (!s.sessionId) return;
  stopStartTimes.delete(instanceId);
  try {
    const { killed } = await launchApi.kill(s.sessionId);
    if (!killed) {
      await reconcileRefusedStop(instanceId, s.sessionId);
      return;
    }
    const cur = launchStore.getState().get(instanceId);
    if (cur.sessionId === s.sessionId && ["running", "launching", "stopping"].includes(cur.phase)) {
      launchStore.getState().patch(instanceId, { phase: "stopping" });
    }
  } catch {
    const cur = launchStore.getState().get(instanceId);
    if (cur.phase === "stopping") launchStore.getState().patch(instanceId, { phase: "running" });
  }
}

export async function previewLaunch(instanceId: string): Promise<void> {
  const account = resolveAccount(instanceId);
  if (!account) {
    toastStore.getState().push("请先添加一个账户", "warning");
    getDeps()?.navigate("/accounts");
    return;
  }
  launchStore.getState().patch(instanceId, { phase: "checking" });
  try {
    const res = await launchApi.preview(instanceId, account.id);
    launchStore.getState().patch(instanceId, { lastPreflight: res.preflight.checks });
  } catch (err) {
    launchStore.getState().patch(instanceId, {
      lastPreflight: failedPreflightChecks(err) ?? [
        { name: "预检", ok: false, detail: err instanceof Error ? err.message : "预检失败" },
      ],
    });
  } finally {
    const cur = launchStore.getState().get(instanceId);
    if (cur.phase === "checking") launchStore.getState().patch(instanceId, { phase: "idle" });
  }
}
