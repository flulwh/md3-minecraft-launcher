import { NAV_NAMES } from "../lib/navNames";
import { Portal } from "solid-js/web";
import { warm } from "../lib/deferred";
import { LazyCommandPalette, LazyShortcutDialog, LazyToastList } from "./deferredUi";
import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, createSignal, For, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import { KeepAliveOutlet, prefetchKeepAlivePages } from "./KeepAlivePages";
import { pinLeavingPage } from "../fluid/pageFlow";
import type { DownloadProgressData, EventEnvelope } from "../api/types";
import { SideNav } from "./SideNav";
import { useCurrentInstance } from "./duskUi";
import { WindowControls } from "./WindowControls";
import { Backdrop } from "../personalize/Backdrop";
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
import { marketApi } from "../api/marketApi";
import { useQueryClient } from "@tanstack/solid-query";
import { qk, useDownloads, useLiveSessions } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";
import { bindActions, startLaunch } from "../lib/actions";
import { APP_NAME } from "../theme/tokens";
import { UpdatePrompt } from "../components/UpdatePrompt";
import { MemoryCleanBanner } from "../components/MemoryCleanBanner";

export function dispatchWsEvent(env: EventEnvelope, qc: ReturnType<typeof useQueryClient>): void {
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
      const { taskId } = env.data as import("../api/types").DownloadStateData;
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
      void qc.invalidateQueries({ queryKey: qk.liveSessions });
      break;
    }
    case "minecraft.started": {
      const d = env.data as { pid: number | null; sessionId: string };
      launchStore.getState().onStarted(env.instanceId ?? "", d.sessionId, d.pid);
      void qc.invalidateQueries({ queryKey: qk.liveSessions });
      break;
    }
    case "minecraft.log": {
      if (!env.instanceId) break;
      // Backend batches log lines ({ lines: [...] }); accept the legacy
      // single-line shape too so mixed-version sessions keep working.
      const d = env.data as import("../api/types").MinecraftLogData & { lines?: import("../api/types").MinecraftLogData[] };
      const store = logStore.getState();
      if (Array.isArray(d.lines)) store.appendMany(env.instanceId, d.lines);
      else if (typeof d.message === "string") store.append(env.instanceId, d);
      break;
    }
    case "minecraft.exit": {
      const d = env.data as import("../api/types").MinecraftExitData;
      launchStore.getState().onExit(env.instanceId ?? "", d.sessionId, d.exitCode);
      void qc.invalidateQueries({ queryKey: qk.liveSessions });
      void qc.invalidateQueries({ queryKey: qk.historySessions });
      void qc.invalidateQueries({ queryKey: qk.playtime });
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
      void qc.invalidateQueries({ queryKey: qk.historySessions });
      void qc.invalidateQueries({ queryKey: qk.playtime });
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
      const { kind } = env.data as import("../api/types").ContentChangedData;
      if (env.instanceId && kind) {
        if (kind === "datapack" || kind === "world") {
          void qc.invalidateQueries({ queryKey: ["market", "worlds", env.instanceId] });
        } else {
          void qc.invalidateQueries({ queryKey: qk.content(env.instanceId, kind) });
        }
        void qc.invalidateQueries({ queryKey: ["market", "installed", env.instanceId] });
      }
      break;
    }
    default:
      break;
  }
}

function pageTitle(path: string): string {
  if (path === "/") return NAV_NAMES.home;
  if (path.startsWith("/versions")) return NAV_NAMES.versions;
  if (path.startsWith("/instances/")) return NAV_NAMES.instanceDetail;
  if (path.startsWith("/instances")) return NAV_NAMES.instances;
  if (path.startsWith("/marketplace")) return NAV_NAMES.market;
  if (path.startsWith("/downloads")) return NAV_NAMES.downloads;
  if (path.startsWith("/multiplayer")) return NAV_NAMES.multiplayer;
  if (path.startsWith("/studio")) return NAV_NAMES.studio;
  if (path.startsWith("/accounts")) return NAV_NAMES.accounts;
  if (path.startsWith("/help")) return NAV_NAMES.help;
  return NAV_NAMES.settings;
}

export function AppShell(_props: { children?: JSX.Element }): JSX.Element {
  const qc = useQueryClient();
  const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
  const navigate = useNavigate();
  const location = useLocation();
  let mainEl: HTMLElement | undefined;
  const scrollPositions = new Map<string, number>();
  let popPending = false;
  const live = useLiveSessions();
  const downloads = useDownloads();
  const paletteOpen = uiStore((state) => state.paletteOpen);
  const { current, selected } = useCurrentInstance();
  createEffect(() => {
    const id = current()?.id;
    if (id && id !== selected()) uiStore.getState().setCurrentInstance(id);
  });
  const playing = launchStore((state) => Object.values(state.byInstance).some((item) => item?.phase === "running"));
  createEffect(() => { document.documentElement.toggleAttribute("data-lq-low", playing()); });
  onCleanup(() => document.documentElement.removeAttribute("data-lq-low"));
  const hasToasts = toastStore((state) => state.toasts.length > 0);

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
        // The cleanup below already recorded the previous position; read it only once.
        if (previousPathname !== undefined && !scrollPositions.has(previousPathname)) scrollPositions.set(previousPathname, main.scrollTop);
        // Keep-alive revisits restore the previous scroll instead of jumping to the top.
        const cached = scrollPositions.get(pathname);
        main.scrollTop = cached !== undefined && (isPop || cached > 0) ? cached : 0;
        const left = previousPathname === undefined ? undefined : scrollPositions.get(previousPathname);
        if (left !== undefined && previousPathname !== pathname) {
          queueMicrotask(() => pinLeavingPage(main, main.scrollTop - left));
        }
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
    onCleanup(prefetchKeepAlivePages());
    const idle = window.requestIdleCallback ?? ((cb: IdleRequestCallback) => window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 0 } as IdleDeadline), 600));
    const idleId = idle(() => {
      warm(LazyToastList, LazyCommandPalette, LazyShortcutDialog);
      const provider = marketStore().provider;
      void qc.prefetchQuery({
        queryKey: ["market", "home", { provider }],
        queryFn: () => marketApi.home({ provider }),
        staleTime: 5 * 60_000,
      });
    });
    onCleanup(() => {
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleId as number);
      else window.clearTimeout(idleId as number);
    });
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
      const target = e.target as HTMLElement | null;
      const typing = Boolean(target && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable));
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey) {
        if (e.key.toLowerCase() === "d") {
          e.preventDefault();
          navigate("/downloads");
          return;
        }
        if (e.key.toLowerCase() === "s") {
          e.preventDefault();
          navigate("/studio");
          return;
        }
      }
      if (!typing && e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        if (target && (["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName) || target.isContentEditable)) return;
        if (document.querySelector("[role='dialog'], [role='listbox'], [role='menu']")) return;
        const selected = uiStore.getState().currentInstanceId;
        if (!selected) return;
        e.preventDefault();
        void startLaunch(selected);
        return;
      }
      if (!typing && e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !typing) {
        const routes = ["/", "/instances", "/marketplace", "/multiplayer", "/studio", "/settings"];
        const index = Number(e.key) - 1;
        if (index >= 0 && index < routes.length) {
          e.preventDefault();
          navigate(routes[index]!);
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        if (e.key.toLowerCase() === "k") {
          e.preventDefault();
          uiStore.getState().setPaletteOpen(!uiStore.getState().paletteOpen);
          return;
        }
        if (e.key === "Enter") {
          const target = e.target as HTMLElement | null;
          if (target && (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName) || target.isContentEditable)) return;
          if (document.querySelector("[role='dialog']")) return;
          e.preventDefault();
          const selected = uiStore.getState().currentInstanceId;
          const history = qc.getQueryData<{ sessions: { instanceId: string; startedAt: string }[] }>(
            [...qk.historySessions],
          );
          const last = selected ?? history?.sessions?.[0]?.instanceId;
          if (last) void startLaunch(last);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    onCleanup(() => window.removeEventListener("keydown", onKey));
  });

  return (
    <div class="fk-shell" data-route={location.pathname === "/" ? "home" : "page"}>
      <div class="dusk-backdrop" aria-hidden="true">
        <Backdrop />
      </div>
      <a class="fk-skip" href="#main-content" onClick={(event) => { event.preventDefault(); mainEl?.focus(); }}>
        跳转到主要内容
      </a>
      <WindowControls />
      <SideNav onShortcuts={() => setShortcutsOpen(true)} />
      <div class="fk-shell__body">
        <main
          class="fk-main"
          id="main-content"
          ref={(el: HTMLElement) => { mainEl = el; }}
          tabIndex={-1}
        >
          <KeepAliveOutlet />
        </main>
      </div>
      <LazyCommandPalette when={paletteOpen()} />
      <LazyShortcutDialog when={shortcutsOpen()} open={shortcutsOpen()} onClose={() => setShortcutsOpen(false)} />
      <UpdatePrompt />
      <MemoryCleanBanner />
      {/* The live region exists up front so the first toast is announced. */}
      <Portal>
        <div class="fk-toaster" aria-live="polite" aria-label="通知">
          <LazyToastList when={hasToasts()} />
        </div>
      </Portal>
    </div>
  );
}
