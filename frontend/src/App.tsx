import { withThemeFade } from "./fluid/themeFade";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { HashRouter, Navigate, Route } from "@solidjs/router";
import { createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { MotionProvider } from "./motion";
import { FluExperience } from "./interaction/FluExperience";
import { ApiError } from "./api/http";
import { AppShell } from "./layout/AppShell";
import { wsClient } from "./ws/wsClient";
import { Events, type ProvisioningFailedData } from "./api/types";
import { toast } from "./stores/toastStore";
import { uiStore } from "./stores/uiStore";
import { workspaceStore } from "./stores/workspaceStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.httpStatus !== undefined && error.httpStatus < 500) {
          return false;
        }
        return failureCount < 2;
      },
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

function ProvisioningFailureListener(): null {
  onMount(() => {
    const dispose = wsClient.on((envelope: { type: string; data: unknown }) => {
      if (envelope.type === Events.PROVISIONING_FAILED) {
        const data = envelope.data as ProvisioningFailedData;
        toast.error(`实例 ${data.instanceId.slice(0, 8)}… 初始化失败：${data.error}`);
      }
    });
    onCleanup(dispose);
  });
  return null;
}

function AppShellRoute(props: { children?: JSX.Element }): JSX.Element {
  return <AppShell>{props.children}</AppShell>;
}

export function App(): JSX.Element {
  const density = workspaceStore((state) => state.density);
  const accent = workspaceStore((state) => state.accent);
  const contrast = workspaceStore((state) => state.contrast);
  const showHints = workspaceStore((state) => state.showHints);
  const [systemMode, setSystemMode] = createSignal<"light" | "dark">("dark");
  const resolvedMode = createMemo(() => {
    const mode = uiStore((state) => state.mode)();
    if (mode !== "system") return mode;
    return systemMode();
  });

  onMount(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemMode = (): void => { setSystemMode(media.matches ? "dark" : "light"); };
    updateSystemMode();
    media.addEventListener?.("change", updateSystemMode);
    onCleanup(() => media.removeEventListener?.("change", updateSystemMode));
  });

  createEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const next = resolvedMode();
    if (root.dataset.theme && root.dataset.theme !== next) withThemeFade(() => { root.dataset.theme = resolvedMode(); });
    else root.dataset.theme = next;
    root.dataset.density = density();
    root.dataset.accent = accent();
    root.dataset.contrast = contrast();
    root.dataset.hints = showHints() ? "on" : "off";
  });

  return (
    <QueryClientProvider client={queryClient}>
      <MotionProvider>
        <ProvisioningFailureListener />
        <FluExperience />
        <HashRouter root={AppShellRoute}>
          {/* Pages are mounted by AppShell keep-alive, not by route teardown. */}
          <Route path="/" component={() => null} />
          <Route path="/instances" component={() => null} />
          <Route path="/instances/:id" component={() => null} />
          <Route path="/marketplace" component={() => null} />
          <Route path="/marketplace/search" component={() => null} />
          <Route path="/marketplace/item/:id" component={() => null} />
          <Route path="/downloads" component={() => null} />
          <Route path="/accounts" component={() => null} />
          <Route path="/studio" component={() => null} />
          <Route path="/settings" component={() => null} />
          <Route path="/help" component={() => null} />
          <Route path="/multiplayer" component={() => null} />
          <Route path="/versions" component={() => null} />
          <Route path="/beta" component={() => <Navigate href="/studio" />} />
          <Route path="/tools" component={() => <Navigate href="/" />} />
          <Route path="*" component={() => <Navigate href="/" />} />
        </HashRouter>
      </MotionProvider>
    </QueryClientProvider>
  );
}
