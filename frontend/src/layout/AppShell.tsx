import { Box, Snackbar } from "../ui";
import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import { MotionPage } from "../motion";
import type { ContentKind, DownloadProgressData, EventEnvelope } from "../api/types";
import { CommandPalette } from "./CommandPalette";
import { Sidebar } from "./Sidebar";
import { StatusBar } from "./StatusBar";
import { TitleBar } from "./TitleBar";
import { downloadStore } from "../stores/downloadStore";
import { installStore } from "../stores/installStore";
import { launchStore } from "../stores/launchStore";
import { logStore } from "../stores/logStore";
import { repairStore } from "../stores/repairStore";
import { toastStore } from "../stores/toastStore";
import { uiStore } from "../stores/uiStore";
import { wsStore } from "../stores/wsStore";
import { wsClient } from "../ws/wsClient";
import { instancesApi } from "../api/instancesApi";
import { useQueryClient } from "@tanstack/solid-query";
import { qk, useDownloads, useLiveSessions } from "../hooks/queries";
import { bindActions, startLaunch } from "../lib/actions";
import { APP_NAME, STATUSBAR_HEIGHT } from "../theme/tokens";

function dispatchWsEvent(env: EventEnvelope, qc: ReturnType<typeof useQueryClient>): void {
  switch (env.type) {
    case "download.progress": {
      // Progress frames arrive batched ({ tasks: [...] }) to keep the renderer
      // from processing dozens of frames per second during multi-file downloads.
      const d = env.data as
        | DownloadProgressData
        | { tasks: DownloadProgressData[] };
      const list = Array.isArray((d as { tasks?: unknown }).tasks)
        ? (d as { tasks: DownloadProgressData[] }).tasks
        : [d as DownloadProgressData];
      downloadStore.getState().onProgressBatch(list);
      break;
    }
    case "download.completed": {
      // Batched payload may carry many completions at once (asset downloads);
      // apply them together and trigger a single downloads refetch.
      const d = env.data as
        | { taskId: string }
        | { tasks: Array<{ taskId: string }> };
      const ids = Array.isArray((d as { tasks?: unknown }).tasks)
        ? (d as { tasks: Array<{ taskId: string }> }).tasks.map((t) => t.taskId)
        : [(d as { taskId: string }).taskId];
      downloadStore.getState().onCompletedBatch(ids);
      void qc.invalidateQueries({ queryKey: qk.downloads });
      break;
    }
    case "download.state": {
      const { taskId } = env.data as { taskId: string; status: "paused" | "cancelled" };
      downloadStore.getState().onCompleted(taskId);
      void qc.invalidateQueries({ queryKey: qk.downloads });
      break;
    }
    case "download.failed":
      downloadStore.getState().onFailed(
        (env.data as { taskId: string }).taskId,
        (env.data as { error?: string }).error,
      );
      void qc.invalidateQueries({ queryKey: qk.downloads });
      break;
    case "repair.progress":
      repairStore.getState().update(env.data as import("../api/types").RepairProgressData);
      break;
    case "install.progress": {
      const snap = env.data as import("../api/types").InstallationSnapshot;
      installStore.getState().update(snap);
      if (["READY", "FAILED", "CANCELLED"].includes(snap.phase)) {
        // Terminal: drop the live panel so a stale message/control doesn't linger.
        installStore.getState().clear(snap.instanceId);
        void qc.invalidateQueries({ queryKey: qk.instances });
        void qc.invalidateQueries({ queryKey: qk.instance(snap.instanceId) });
      }
      if (snap.phase === "FAILED") {
        toastStore.getState().push(`${snap.instanceId.slice(0, 8)}… 安装失败：${snap.error ?? "未知错误"}`, "error");
      }
      if (snap.phase === "READY") {
        toastStore.getState().push(`${snap.instanceId.slice(0, 8)}… 安装完成`, "success");
      }
      break;
    }
    case "minecraft.starting": {
      const d = env.data as { pid: number | null; sessionId: string };
      launchStore.getState().onStarting(env.instanceId ?? "", d.sessionId, d.pid);
      break;
    }
    case "minecraft.started": {
      const d = env.data as { pid: number | null; sessionId: string };
      launchStore.getState().onStarted(env.instanceId ?? "", d.sessionId, d.pid);
      break;
    }
    case "minecraft.log":
      if (env.instanceId) logStore.getState().append(env.instanceId, env.data as import("../api/types").MinecraftLogData);
      break;
    case "minecraft.exit": {
      const d = env.data as { exitCode: number | null; signal?: string | null; sessionId: string };
      launchStore.getState().onExit(env.instanceId ?? "", d.sessionId, d.exitCode);
      void qc.invalidateQueries({ queryKey: qk.liveSessions });
      void qc.invalidateQueries({ queryKey: qk.historySessions });
      break;
    }
    case "minecraft.crash": {
      const d = env.data as import("../api/types").MinecraftCrashData;
      launchStore.getState().onCrash(
        env.instanceId ?? "",
        d.sessionId,
        d.reason,
        d.exitCode ?? null,
        d.diagnosis ?? null,
      );
      toastStore.getState().push(`Minecraft 异常退出：${d.reason}`, "error");
      void qc.invalidateQueries({ queryKey: qk.liveSessions });
      break;
    }
    case "instance.updated": {
      const d = env.data as { id: string; action: string };
      void qc.invalidateQueries({ queryKey: qk.instances });
      if (d.action !== "deleted") void qc.invalidateQueries({ queryKey: qk.instance(d.id) });
      break;
    }
    case "java.scan.done":
      void qc.invalidateQueries({ queryKey: qk.java });
      break;
    case "content.changed": {
      const kind = (env.data as { kind: ContentKind }).kind;
      if (env.instanceId && kind) {
        void qc.invalidateQueries({ queryKey: qk.content(env.instanceId, kind) });
        void qc.invalidateQueries({ queryKey: ["market", "installed", env.instanceId] });
      }
      break;
    }
    default:
      break;
  }
}

function pageTitle(path: string): string {
  if (path === "/") return "启动";
  if (path.startsWith("/instances/")) return "实例详情";
  if (path.startsWith("/instances")) return "实例";
  if (path.startsWith("/marketplace")) return "市场";
  if (path.startsWith("/downloads")) return "下载";
  if (path.startsWith("/accounts")) return "账户";
  return "设置";
}

export function AppShell(props: { children?: JSX.Element }): JSX.Element {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  let mainEl: HTMLElement | undefined;
  const scrollPositions = new Map<string, number>();
  let popPending = false;
  const live = useLiveSessions();
  const downloads = useDownloads();

  onMount(() => {
    const onPopState = (): void => {
      popPending = true;
    };
    window.addEventListener("popstate", onPopState);
    onCleanup(() => window.removeEventListener("popstate", onPopState));
  });

  // Restore the scroll position when returning through browser history, and
  // reset it for forward navigation. Solid's router history has no per-entry
  // key, so track POP navigations ourselves via the native popstate event.
  createEffect(
    on(
      () => location.pathname,
      (pathname, previousPathname) => {
        const main = mainEl;
        if (!main) return;
        const isPop = popPending;
        popPending = false;
        if (previousPathname !== undefined) scrollPositions.set(previousPathname, main.scrollTop);
        main.scrollTop = isPop ? (scrollPositions.get(pathname) ?? 0) : 0;
        document.title = `${pageTitle(pathname)} · ${APP_NAME}`;
        onCleanup(() => {
          if (mainEl) scrollPositions.set(pathname, mainEl.scrollTop);
        });
      },
      { defer: true },
    ),
  );

  onMount(() => {
    document.title = `${pageTitle(location.pathname)} · ${APP_NAME}`;
  });

  onMount(() => {
    bindActions({ qc, navigate: (p) => navigate(p) });
    wsClient.connect();
    const off = wsClient.on((env) => dispatchWsEvent(env, qc));
    onCleanup(off);
  });

  createEffect(() => {
    const data = live.data;
    if (data) launchStore.getState().hydrate(data.sessions);
  });

  createEffect(() => {
    const data = downloads.data;
    if (data) downloadStore.getState().applyInitial(data.tasks);
  });

  // Reconcile the live install store against the server whenever the socket
  // (re)connects. WebSocket events published while offline are never replayed,
  // so a terminal install (READY/FAILED/CANCELLED) or a backend restart could
  // otherwise leave a stale "正在安装的实例" row behind forever.
  const connected = wsStore((s) => s.connected);
  createEffect(() => {
    if (!connected()) return;
    // Events can be missed while disconnected; refresh the corresponding snapshots.
    void qc.invalidateQueries({ queryKey: qk.downloads });
    void qc.invalidateQueries({ queryKey: qk.liveSessions });
    // The backend may have restarted and reconciled interrupted installs while
    // this client was offline; refetch instance rows so persisted status chips
    // (e.g. a stale "安装中") do not survive the reconnect.
    void qc.invalidateQueries({ queryKey: qk.instances });
    let cancelled = false;
    void instancesApi
      .activeInstalls()
      .then((snaps) => {
        if (cancelled) return;
        const store = installStore.getState();
        const before = Object.keys(store.active);
        const active = new Set(snaps.map((s) => s.instanceId));
        for (const snap of snaps) store.update(snap);
        for (const id of before) {
          if (!active.has(id)) store.clear(id);
        }
      })
      .catch(() => {
        /* server may be mid-restart; the next reconnect retries */
      });
    onCleanup(() => {
      cancelled = true;
    });
  });

  onMount(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        if (e.key.toLowerCase() === "k") {
          e.preventDefault();
          uiStore.getState().setPaletteOpen(!uiStore.getState().paletteOpen);
          return;
        }
        if (e.key === "Enter") {
          const target = e.target as HTMLElement | null;
          if (target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
          e.preventDefault();
          const history = qc.getQueryData<{ sessions: { instanceId: string; startedAt: string }[] }>(
            [...qk.historySessions],
          );
          const last = history?.sessions?.[0]?.instanceId;
          if (last) void startLaunch(last);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });

  const toasts = toastStore((s) => s.toasts);
  const dismissToast = toastStore((s) => s.dismiss);

  return (
    <Box class="fabric-app-shell" sx={{ height: "100dvh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <Box component="a" href="#main-content" onClick={(event: MouseEvent) => { event.preventDefault(); mainEl?.focus(); }}
        sx={{ position: "fixed", top: 8, left: 8, zIndex: 2000, px: 2, py: 1, bgcolor: "background.paper", color: "text.primary", border: "2px solid", borderColor: "primary.main", borderRadius: 1, transform: "translateY(-150%)", "&:focus-visible": { transform: "translateY(0)" } }}>
        跳转到主要内容
      </Box>
      <TitleBar />
      <Box class="fabric-shell-body" sx={{ flex: 1, display: "flex", minHeight: 0 }}>
        <Sidebar />
        <Box class="fabric-main" component="main" id="main-content" ref={(el: HTMLElement) => { mainEl = el; }} tabIndex={-1} sx={{ flex: 1, minWidth: 0, overflowY: "auto", scrollPadding: 2, outline: "none" }}>
          {/* Keep the motion/style host mounted while the router swaps the
              page outlet. Keyed remounts dispose runtime injected styles and
              cancel CSS/Web Animations during every sidebar navigation. */}
          <MotionPage>
            {props.children}
          </MotionPage>
        </Box>
      </Box>
      <StatusBar />
      <CommandPalette />
      <For each={toasts()}>
        {(t) => (
          <Snackbar
            open
            autoHideDuration={4000}
            onClose={() => dismissToast(t.id)}
            message={t.message}
            anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
            sx={{ bottom: `calc(${STATUSBAR_HEIGHT}px + 16px)` }}
          />
        )}
      </For>
    </Box>
  );
}
