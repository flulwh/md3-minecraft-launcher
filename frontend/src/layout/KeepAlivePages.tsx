import { useLocation, useNavigate, useParams, useSearchParams, type Params, type SetParams } from "@solidjs/router";
import {
  createEffect,
  createSelector,
  createSignal,
  ErrorBoundary,
  For,
  onCleanup,
  useContext,
  type JSX,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { HomePage } from "../pages/HomePage";
import { enterPage, leaveDuration, leavePage } from "../fluid/pageFlow";
import { ErrorState } from "../fabrickit";
import { pageSource, StablePage, type PageSource } from "../motion/StablePage";
import { MAX_CACHED_PAGES, trimCachedPaths } from "./pageCache";
import { PagePending } from "./PagePending";
import { KeepAlivePageContext, type KeepAlivePageValue } from "./pageActivity";

export { usePageActive } from "./pageActivity";

const AccountsPage = pageSource(() => import("../pages/AccountsPage").then((mod) => mod.AccountsPage));
const DownloadsPage = pageSource(() => import("../pages/DownloadsPage").then((mod) => mod.DownloadsPage));
const HelpPage = pageSource(() => import("../pages/HelpPage").then((mod) => mod.HelpPage));
const InstanceDetailPage = pageSource(() => import("../pages/InstanceDetailPage").then((mod) => mod.InstanceDetailPage));
const InstancesPage = pageSource(() => import("../pages/InstancesPage").then((mod) => mod.InstancesPage));
const MarketDetailPage = pageSource(() => import("../pages/MarketDetailPage").then((mod) => mod.MarketDetailPage));
const MarketplacePage = pageSource(() => import("../pages/MarketplacePage").then((mod) => mod.MarketplacePage));
const MarketSearchPage = pageSource(() => import("../pages/MarketSearchPage").then((mod) => mod.MarketSearchPage));
const SettingsPage = pageSource(() => import("../pages/SettingsPage").then((mod) => mod.SettingsPage));
const StudioPage = pageSource(() => import("../pages/StudioPage").then((mod) => mod.StudioPage));
const MultiplayerPage = pageSource(() => import("../pages/MultiplayerPage").then((mod) => mod.MultiplayerPage));
const VersionsPage = pageSource(() => import("../pages/VersionsPage").then((mod) => mod.VersionsPage));

const PAGE_LOADERS = [
  InstancesPage,
  VersionsPage,
  MarketplacePage,
  MultiplayerPage,
  DownloadsPage,
  SettingsPage,
  StudioPage,
  InstanceDetailPage,
  AccountsPage,
  HelpPage,
  MarketSearchPage,
  MarketDetailPage,
];

/** Warm lazy route chunks after the first screen is idle so startup stays cheap. */
export function prefetchKeepAlivePages(): () => void {
  if (typeof window === "undefined") return () => undefined;
  let cancelled = false;
  let cancelScheduled: () => void = () => undefined;
  const schedule = (cb: () => void): void => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => cb(), { timeout: 1600 });
      cancelScheduled = () => window.cancelIdleCallback?.(id);
      return;
    }
    const id = window.setTimeout(cb, 240);
    cancelScheduled = () => window.clearTimeout(id);
  };
  const run = (index: number): void => {
    const load = PAGE_LOADERS[index];
    if (!load || cancelled) return;
    void load.load().catch(() => undefined).finally(() => schedule(() => run(index + 1)));
  };
  schedule(() => run(0));
  return () => {
    cancelled = true;
    cancelScheduled();
  };
}

const homeSource = pageSource(() => Promise.resolve(HomePage));

function resolvePage(pathname: string): PageSource | null {
  if (pathname === "/") return homeSource;
  if (pathname === "/instances") return InstancesPage;
  if (/^\/instances\/[^/]+$/.test(pathname)) return InstanceDetailPage;
  if (pathname === "/marketplace") return MarketplacePage;
  if (pathname === "/marketplace/search") return MarketSearchPage;
  if (/^\/marketplace\/item\/[^/]+$/.test(pathname)) return MarketDetailPage;
  if (pathname === "/downloads") return DownloadsPage;
  if (pathname === "/accounts") return AccountsPage;
  if (pathname === "/studio") return StudioPage;
  if (pathname === "/settings") return SettingsPage;
  if (pathname === "/help") return HelpPage;
  if (pathname === "/multiplayer") return MultiplayerPage;
  if (pathname === "/versions") return VersionsPage;
  return null;
}

function parseSearch(search: string): Record<string, string> {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const out: Record<string, string> = {};
  for (const [key, value] of params.entries()) out[key] = value;
  return out;
}

function parseParams(pathname: string): Params {
  const instance = pathname.match(/^\/instances\/([^/]+)$/);
  if (instance?.[1]) return { id: decodeURIComponent(instance[1]) };
  const market = pathname.match(/^\/marketplace\/item\/([^/]+)$/);
  if (market?.[1]) return { id: decodeURIComponent(market[1]) };
  return {};
}

/**
 * Router params stay live for the visible page and freeze for hidden keep-alive
 * pages, so a cached instance detail does not follow the next instance id.
 */
export function usePageParams<T extends Params = Params>(): T {
  const live = useParams<T>();
  const page = useContext(KeepAlivePageContext);
  const [frozen, setFrozen] = createStore<Params>({ ...live });
  createEffect(() => {
    if (!page || page.active()) setFrozen(reconcile({ ...live }));
  });
  return new Proxy({} as T, {
    get(_target, key: string) {
      const source = !page || page.active() ? live : frozen;
      return source[key];
    },
  });
}

export function usePageSearchParams<T extends Record<string, string | undefined>>(): [
  Partial<T>,
  (params: SetParams, options?: Partial<{ replace: boolean; scroll: boolean; resolve: boolean }>) => void,
] {
  const [live, setLive] = useSearchParams<T>();
  const page = useContext(KeepAlivePageContext);
  const location = useLocation();
  const [frozen, setFrozen] = createStore<Record<string, string>>(parseSearch(location.search));

  createEffect(() => {
    if (!page || page.active()) setFrozen(reconcile(parseSearch(location.search)));
  });

  const params = new Proxy({} as Partial<T>, {
    get(_target, key: string) {
      if (!page || page.active()) return live[key as keyof T];
      return frozen[key] as T[keyof T] | undefined;
    },
  });

  const setParams: (
    params: SetParams,
    options?: Partial<{ replace: boolean; scroll: boolean; resolve: boolean }>,
  ) => void = (next, options) => {
    if (page && !page.active()) return;
    setLive(next, options);
  };

  return [params, setParams];
}

function KeepAlivePage(props: { path: string; active: boolean; leaving: boolean; children: JSX.Element }): JSX.Element {
  let content!: HTMLDivElement;
  let pageEl!: HTMLDivElement;
  let visited = false;
  createEffect(() => {
    if (!props.active) return;
    const stop = enterPage(content, visited);
    visited = true;
    onCleanup(stop);
  });
  createEffect(() => {
    if (!props.leaving) return;
    const animation = leavePage(pageEl);
    onCleanup(() => animation?.cancel());
  });
  const value: KeepAlivePageValue = {
    path: props.path,
    active: () => props.active,
  };
  return (
    <KeepAlivePageContext.Provider value={value}>
      <div
        ref={pageEl}
        class="keep-alive-page"
        data-keep-alive-path={props.path}
        data-page-active={props.active ? "" : undefined}
        data-page-leaving={props.leaving ? "" : undefined}
        aria-hidden={props.active ? undefined : "true"}
        inert={!props.active}
      >
        <div ref={content} data-motion-page="">{props.children}</div>
      </div>
    </KeepAlivePageContext.Provider>
  );
}

function CachedRoute(props: { path: string }): JSX.Element {
  const source = resolvePage(props.path);
  if (!source) return null;
  const failure = (error: unknown, retry: () => void): JSX.Element => (
    <div class="page-pending"><ErrorState error={error} onRetry={retry} title="无法载入页面" /></div>
  );
  // A render error stays inside its page, so navigation keeps working.
  return (
    <ErrorBoundary fallback={failure}>
      {source === homeSource ? <HomePage /> : <StablePage source={source} fallback={() => <PagePending />} error={failure} />}
    </ErrorBoundary>
  );
}

/**
 * AppShell keeps visited routes mounted and hides the inactive ones.
 * `@solidjs/router` 0.15 has no persist/keep-alive flag, so the shell owns the cache.
 */
export function KeepAliveOutlet(): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const initial = resolvePage(location.pathname) ? [location.pathname] : [];
  const [paths, setPaths] = createSignal<string[]>(initial);
  const [leaving, setLeaving] = createSignal<string | null>(null);
  let recency = [...initial];
  let previous = initial[0] ?? "/";
  let leaveTimer = 0;

  createEffect(() => {
    const pathname = location.pathname;
    if (pathname === "/beta") {
      navigate("/studio", { replace: true });
      return;
    }
    if (!resolvePage(pathname)) {
      navigate("/", { replace: true });
      return;
    }
    if (previous !== pathname) {
      const exitMs = leaveDuration();
      setLeaving(exitMs > 0 ? previous : null);
      window.clearTimeout(leaveTimer);
      if (exitMs > 0) leaveTimer = window.setTimeout(() => setLeaving(null), exitMs);
      previous = pathname;
    }
    recency = [...recency.filter((path) => path !== pathname), pathname];
    setPaths((prev) => {
      if (prev.includes(pathname)) {
        return prev.length > MAX_CACHED_PAGES ? trimCachedPaths(prev, recency) : prev;
      }
      return trimCachedPaths([...prev, pathname], recency);
    });
  });

  onCleanup(() => window.clearTimeout(leaveTimer));

  const isActive = createSelector(() => location.pathname);

  return (
    <For each={paths()}>
      {(path) => (
        <KeepAlivePage path={path} active={isActive(path)} leaving={leaving() === path}>
          <CachedRoute path={path} />
        </KeepAlivePage>
      )}
    </For>
  );
}
