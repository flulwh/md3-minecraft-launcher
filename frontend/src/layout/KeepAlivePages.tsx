import { useLocation, useNavigate, useParams, useSearchParams, type Params, type SetParams } from "@solidjs/router";
import {
  createContext,
  createEffect,
  createSelector,
  createSignal,
  For,
  lazy,
  onCleanup,
  Suspense,
  useContext,
  type Accessor,
  type Component,
  type JSX,
} from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { HomePage } from "../pages/HomePage";
import { enterPage } from "../fluid/pageFlow";
import { PagePending } from "./PagePending";

const loadAccountsPage = () => import("../pages/AccountsPage");
const loadDownloadsPage = () => import("../pages/DownloadsPage");
const loadHelpPage = () => import("../pages/HelpPage");
const loadInstanceDetailPage = () => import("../pages/InstanceDetailPage");
const loadInstancesPage = () => import("../pages/InstancesPage");
const loadMarketDetailPage = () => import("../pages/MarketDetailPage");
const loadMarketplacePage = () => import("../pages/MarketplacePage");
const loadMarketSearchPage = () => import("../pages/MarketSearchPage");
const loadSettingsPage = () => import("../pages/SettingsPage");
const loadStudioPage = () => import("../pages/StudioPage");

const AccountsPage = lazy(() => loadAccountsPage().then((mod) => ({ default: mod.AccountsPage })));
const DownloadsPage = lazy(() => loadDownloadsPage().then((mod) => ({ default: mod.DownloadsPage })));
const HelpPage = lazy(() => loadHelpPage().then((mod) => ({ default: mod.HelpPage })));
const InstanceDetailPage = lazy(() => loadInstanceDetailPage().then((mod) => ({ default: mod.InstanceDetailPage })));
const InstancesPage = lazy(() => loadInstancesPage().then((mod) => ({ default: mod.InstancesPage })));
const MarketDetailPage = lazy(() => loadMarketDetailPage().then((mod) => ({ default: mod.MarketDetailPage })));
const MarketplacePage = lazy(() => loadMarketplacePage().then((mod) => ({ default: mod.MarketplacePage })));
const MarketSearchPage = lazy(() => loadMarketSearchPage().then((mod) => ({ default: mod.MarketSearchPage })));
const SettingsPage = lazy(() => loadSettingsPage().then((mod) => ({ default: mod.SettingsPage })));
const StudioPage = lazy(() => loadStudioPage().then((mod) => ({ default: mod.StudioPage })));

const PAGE_LOADERS = [
  loadInstancesPage,
  loadMarketplacePage,
  loadHelpPage,
  loadSettingsPage,
  loadInstanceDetailPage,
  loadStudioPage,
  loadAccountsPage,
  loadDownloadsPage,
  loadMarketSearchPage,
  loadMarketDetailPage,
];

/** Warm lazy route chunks after first paint so the first visit does not flash a skeleton. */
export function prefetchKeepAlivePages(): void {
  if (typeof window === "undefined") return;
  const schedule = (cb: () => void): void => {
    window.setTimeout(cb, 32);
  };
  const run = (index: number): void => {
    const load = PAGE_LOADERS[index];
    if (!load) return;
    void load().finally(() => schedule(() => run(index + 1)));
  };
  schedule(() => run(0));
}

const MAX_CACHED_PAGES = 10;
const STICKY_PATHS = new Set([
  "/",
  "/instances",
  "/marketplace",
  "/marketplace/search",
  "/downloads",
  "/studio",
  "/accounts",
  "/settings",
  "/help",
]);

function trimCachedPaths(paths: string[], recency: readonly string[]): string[] {
  if (paths.length <= MAX_CACHED_PAGES) return paths;
  const next = [...paths];
  while (next.length > MAX_CACHED_PAGES) {
    const victim =
      recency.find((path) => next.includes(path) && !STICKY_PATHS.has(path)) ??
      next.find((path) => !STICKY_PATHS.has(path)) ??
      next[0];
    const dropAt = victim === undefined ? -1 : next.indexOf(victim);
    if (dropAt === -1) break;
    next.splice(dropAt, 1);
  }
  return next;
}

interface KeepAlivePageValue {
  path: string;
  active: Accessor<boolean>;
}

const KeepAlivePageContext = createContext<KeepAlivePageValue>();

function resolvePage(pathname: string): Component | null {
  if (pathname === "/") return HomePage;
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

/** True while this cached page is the visible route. Pages outside the cache stay active. */
export function usePageActive(): Accessor<boolean> {
  const page = useContext(KeepAlivePageContext);
  return () => page?.active() ?? true;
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

function KeepAlivePage(props: { path: string; active: boolean; children: JSX.Element }): JSX.Element {
  let content!: HTMLDivElement;
  let visited = false;
  createEffect(() => {
    if (!props.active) return;
    const animation = enterPage(content, props.path, visited);
    visited = true;
    onCleanup(() => animation?.cancel());
  });
  const value: KeepAlivePageValue = {
    path: props.path,
    active: () => props.active,
  };
  return (
    <KeepAlivePageContext.Provider value={value}>
      <div
        class="keep-alive-page"
        data-keep-alive-path={props.path}
        data-page-active={props.active ? "" : undefined}
        aria-hidden={props.active ? undefined : "true"}
        inert={!props.active}
      >
        <div ref={content} data-motion-page="">{props.children}</div>
      </div>
    </KeepAlivePageContext.Provider>
  );
}

function CachedRoute(props: { path: string }): JSX.Element {
  const page = resolvePage(props.path);
  if (!page) return null;
  const Page = page;
  return (
    <Suspense fallback={<PagePending />}>
      <Page />
    </Suspense>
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
  let recency = [...initial];

  createEffect(() => {
    const pathname = location.pathname;
    if (!resolvePage(pathname)) {
      navigate("/", { replace: true });
      return;
    }
    recency = [...recency.filter((path) => path !== pathname), pathname];
    setPaths((prev) => {
      if (prev.includes(pathname)) {
        return prev.length > MAX_CACHED_PAGES ? trimCachedPaths(prev, recency) : prev;
      }
      return trimCachedPaths([...prev, pathname], recency);
    });
  });

  const isActive = createSelector(() => location.pathname);

  return (
    <For each={paths()}>
      {(path) => (
        <KeepAlivePage path={path} active={isActive(path)}>
          <CachedRoute path={path} />
        </KeepAlivePage>
      )}
    </For>
  );
}
