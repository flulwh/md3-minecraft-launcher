import { CssBaseline, GlobalStyles, ThemeProvider } from "@suid/material";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { HashRouter, Navigate, Route } from "@solidjs/router";
import { createMemo, onCleanup, onMount, type JSX } from "solid-js";
import { MotionProvider } from "./motion";
import "./design-system/tokens/surfaces.css";
import { ApiError } from "./api/http";
import { AppShell } from "./layout/AppShell";
import { AccountsPage } from "./pages/AccountsPage";
import { DownloadsPage } from "./pages/DownloadsPage";
import { HomePage } from "./pages/HomePage";
import { InstanceDetailPage } from "./pages/InstanceDetailPage";
import { InstancesPage } from "./pages/InstancesPage";
import { MarketDetailPage } from "./pages/MarketDetailPage";
import { MarketplacePage } from "./pages/MarketplacePage";
import { MarketSearchPage } from "./pages/MarketSearchPage";
import { SettingsPage } from "./pages/SettingsPage";
import { darkTheme, lightTheme } from "./theme/createAppTheme";
import { wsClient } from "./ws/wsClient";
import { Events, type ProvisioningFailedData } from "./api/types";
import { toast } from "./stores/toastStore";
import { uiStore } from "./stores/uiStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.httpStatus !== undefined && error.httpStatus < 500) {
          return false;
        }
        return failureCount < 2;
      },
      refetchOnWindowFocus: true,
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

const globalStyles = {
  "html, body, #root": { height: "100%" },
  "@media (prefers-reduced-motion: reduce)": { "*": { scrollBehavior: "auto !important" } },
  "@media (pointer: fine)": { html: { overscrollBehavior: "none" } },
  "@media (pointer: coarse)": { "input, textarea, select": { fontSize: "16px !important" } },
  "button, a, input, select, textarea": { touchAction: "manipulation" },
  "[role=link], button, a": { WebkitTapHighlightColor: "transparent" },
  "::selection": { bgcolor: "primary.container" },
  "*::-webkit-scrollbar": { width: 10, height: 10 },
  "*::-webkit-scrollbar-thumb": {
    background: "rgba(128,128,128,0.35)", borderRadius: 8, border: "2px solid transparent", backgroundClip: "content-box",
  },
  "*::-webkit-scrollbar-thumb:hover": { background: "rgba(128,128,128,0.55)", backgroundClip: "content-box", border: "2px solid transparent" },
  "*:focus-visible": { outline: "2px solid #549944", outlineOffset: 2 },
};

function AppShellRoute(props: { children?: JSX.Element }): JSX.Element {
  return <AppShell>{props.children}</AppShell>;
}

export function App(): JSX.Element {
  const resolvedMode = createMemo(() => {
    const mode = uiStore((state) => state.mode)();
    if (mode !== "system") return mode;
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  return (
    <QueryClientProvider client={queryClient}>
      <MotionProvider>
        <ThemeProvider theme={resolvedMode() === "dark" ? darkTheme : lightTheme}>
          <CssBaseline enableColorScheme />
          <GlobalStyles styles={globalStyles as never} />
          <ProvisioningFailureListener />
          <HashRouter root={AppShellRoute}>
            <Route path="/" component={HomePage} />
            <Route path="/instances" component={InstancesPage} />
            <Route path="/instances/:id" component={InstanceDetailPage} />
            <Route path="/marketplace" component={MarketplacePage} />
            <Route path="/marketplace/search" component={MarketSearchPage} />
            <Route path="/marketplace/item/:id" component={MarketDetailPage} />
            <Route path="/downloads" component={DownloadsPage} />
            <Route path="/accounts" component={AccountsPage} />
            <Route path="/settings" component={SettingsPage} />
            <Route path="*" component={() => <Navigate href="/" />} />
          </HashRouter>
        </ThemeProvider>
      </MotionProvider>
    </QueryClientProvider>
  );
}
