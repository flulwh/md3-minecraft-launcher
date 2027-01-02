import { NAV_NAMES } from "../lib/navNames";
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { usePageActive, usePageSearchParams } from "../layout/KeepAlivePages";
import type { MarketContentType, MarketItemSummary, MarketProviderId } from "../api/types";
import { MarketGridSkeleton, MarketItemCard, typeLabel } from "../components/MarketItemCard";
import { settledData } from "../components/downloadListLayout";
import {
  ActiveFilterChips,
  CategoryChips,
  LoaderChips,
  MarketAdapterBar,
  MarketLoadingHint,
  MarketPager,
  MarketProviderChips,
  ShaderLoaderChips,
  SortSelect,
  VersionControls,
  categoriesForType,
  useResultsScroll,
  useMarketFilters,
} from "../components/MarketFilters";
import { AppIcon } from "../design-system/AppIcon";
import { useAfterPaint } from "../hooks/useAfterPaint";
import { pageOf } from "../lib/chineseMarket";
import { useChineseMarket, useMarketHome, useMarketProviders, useMarketSearch } from "../hooks/queries";
import { downloadText } from "../lib/toolkit";
import { marketStore } from "../stores/marketStore";
import { toast } from "../stores/toastStore";
import { workspaceStore } from "../stores/workspaceStore";
import { Badge, Button, Confirm, EmptyState, ErrorState, Kbd, PageHeader } from "../fabrickit";
import { OfficialMore } from "../features/OfficialGroup";

type MarketView = MarketContentType | "all" | "favorites" | "chinese";

const VIEWS: { value: MarketView; label: string; hint: string; icon: string }[] = [
  { value: "all", label: "全部资源", hint: "总览与推荐", icon: "storefront" },
  { value: "mod", label: "Mod", hint: "玩法、优化与前置", icon: "extension" },
  { value: "modpack", label: "整合包", hint: "整套玩法与配置", icon: "package_2" },
  { value: "resourcepack", label: "资源包", hint: "材质、声音与字体", icon: "palette" },
  { value: "shader", label: "光影", hint: "画面风格与性能", icon: "sparkles" },
  { value: "datapack", label: "数据包", hint: "世界规则与玩法", icon: "datapack" },
  { value: "world", label: "存档", hint: "地图、冒险与建筑", icon: "public" },
  { value: "chinese", label: "汉化", hint: "中文资源包、Mod 与整合包", icon: "translate" },
  { value: "favorites", label: "收藏夹", hint: "本机稍后安装清单", icon: "star" },
];

const TYPE_VIEWS: MarketContentType[] = ["mod", "modpack", "resourcepack", "shader", "datapack", "world"];

const VIEW_DESCRIPTIONS: Record<MarketView, string> = {
  all: "浏览 Mod、整合包、资源包、光影、数据包与存档，进入分类后可进一步筛选。",
  mod: "玩法、优化、库与工具 Mod；会按所选实例的加载器与游戏版本适配。",
  modpack: "成组的 Mod、配置与任务线，可在详情页一键安装，也可导入本地包。",
  resourcepack: "材质、声音与字体资源包，不区分 Mod 加载器，只校验游戏版本。",
  shader: "光影包需要 Iris 或 OptiFine 才能生效；可按加载器、画风与性能档位筛选。",
  datapack: "数据包装入某个世界存档的 datapacks 目录；安装时需要选择目标世界。",
  world: "存档会作为新的世界保存到实例的 saves 目录，不会覆盖已有存档。",
  chinese: "汇总 Modrinth 与 CurseForge 上的中文翻译内容，暂未接入 BBSMC。",
  favorites: "收藏保存在本机，可导出为 JSON 带到另一台机器；它不是云端账号收藏。",
};

const FALLBACK_PROVIDERS: MarketProviderId[] = ["modrinth"];

function isType(value: MarketView): value is MarketContentType {
  return value !== "all" && value !== "favorites" && value !== "chinese";
}

function contentTypeOf(value: MarketView | undefined): MarketContentType | undefined {
  return value && isType(value) ? value : undefined;
}

function parseView(raw: string | undefined): MarketView {
  return raw === "mod" || raw === "modpack" || raw === "resourcepack" || raw === "shader" ||
    raw === "datapack" || raw === "world" || raw === "favorites" || raw === "chinese"
    ? raw
    : "all";
}

function FeedSection(props: { title: string; hint: string; icon: string; items: MarketItemSummary[] | undefined }) {
  return (
    <Show when={props.items && props.items.length > 0}>
      <section class="market-feed" aria-label={props.title}>
        <header class="market-feed__head">
          <span class="market-feed__icon"><AppIcon name={props.icon} size={16} /></span>
          <h2>{props.title}</h2>
          <span class="market-feed__hint">{props.hint}</span>
          <span class="market-feed__count">{props.items!.length}</span>
        </header>
        <div class="market-grid">
          <For each={props.items}>{(item) => <MarketItemCard item={item} />}</For>
        </div>
      </section>
    </Show>
  );
}

export function MarketplacePage() {
  const navigate = useNavigate();
  const pageActive = usePageActive();
  const fetchReady = useAfterPaint(pageActive);
  const [searchParams, setSearchParams] = usePageSearchParams<{ type?: string; provider?: string }>();
  const [q, setQ] = createSignal("");
  const [clearOpen, setClearOpen] = createSignal(false);
  const [page, setPage] = createSignal(1);
  const [restFeeds, setRestFeeds] = createSignal(false);
  const [loadedView, setLoadedView] = createSignal<MarketView>();
  onMount(() => {
    requestAnimationFrame(() => setRestFeeds(true));
  });
  const PAGE_SIZE = 30;
  const view = (): MarketView => parseView(typeof searchParams.type === "string" ? searchParams.type : undefined);
  const viewType = (): MarketContentType | undefined => contentTypeOf(view());
  // Favorites are local, so they never need a placeholder frame.
  const contentReady = () => view() === "favorites" || loadedView() === view();
  const loadedType = (): MarketContentType | undefined => contentTypeOf(loadedView());
  const loaderDriven = () => view() === "mod" || view() === "modpack";

  // Rail and title switch on the click. Result grids and network wait until
  // that shell has painted, so the category change does not hitch first.
  createEffect(() => {
    const next = view();
    if (!pageActive() || loadedView() === next) return;
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    const reveal = (): void => {
      if (!cancelled) setLoadedView(next);
    };
    if (typeof requestAnimationFrame === "function") {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(reveal);
      });
    }
    const timer = window.setTimeout(reveal, 48);
    onCleanup(() => {
      cancelled = true;
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    });
  });

  const st = marketStore();
  const filters = useMarketFilters(viewType);
  const isChinese = () => view() === "chinese";
  const browsing = () => Boolean(viewType()) || isChinese();
  const providersQ = useMarketProviders(fetchReady);
  const providers = () => settledData(providersQ) ?? FALLBACK_PROVIDERS;
  const providersKnown = () => Boolean(settledData(providersQ) || providersQ.error);
  const providerLabel = (): string => (provider() === "curseforge" ? "CurseForge" : "Modrinth");
  // Worlds are a CurseForge-only project type (Modrinth has no equivalent).
  const typeProviders = (): MarketProviderId[] =>
    viewType() === "world" ? providers().filter((id) => id === "curseforge") : providers();
  const provider = () => st.provider;
  const home = useMarketHome(
    () => ({ provider: provider(), mcVersion: filters.mcVersion, ...(filters.shaderLoader ? { shaderLoader: filters.shaderLoader } : {}) }),
    () => view() === "all" && contentReady() && fetchReady(),
  );
  const homeData = () => settledData(home);
  const typedSearch = useMarketSearch(() => ({
    q: "",
    provider: provider(),
    ...(loadedType() ? { type: loadedType() } : {}),
    ...(loadedType() && (loadedType() === "mod" || loadedType() === "modpack") && filters.loader ? { loader: filters.loader } : {}),
    ...(filters.mcVersion ? { mcVersion: filters.mcVersion } : {}),
    ...(loadedType() && filters.categories.length > 0
      ? { categories: filters.categories.filter((category) => categoriesForType(loadedType()).some((entry) => entry.value === category)) }
      : {}),
    ...(loadedType() === "shader" && filters.shaderLoader ? { shaderLoader: filters.shaderLoader } : {}),
    index: filters.sort,
    offset: (page() - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  }), () => Boolean(loadedType()) && contentReady() && typeProviders().includes(provider()) && fetchReady());
  const chineseSearch = useChineseMarket(
    () => ({ provider: provider(), ...(filters.mcVersion ? { mcVersion: filters.mcVersion } : {}), index: filters.sort }),
    () => loadedView() === "chinese" && contentReady() && typeProviders().includes(provider()) && fetchReady(),
  );
  const chinesePage = createMemo(() => (() => {
    const data = settledData(chineseSearch);
    return data ? pageOf(data, page(), PAGE_SIZE) : undefined;
  })());
  const search = {
    get data() { return isChinese() ? chinesePage() : settledData(typedSearch); },
    get error() { return isChinese() ? chineseSearch.error : typedSearch.error; },
    get isFetching() { return isChinese() ? chineseSearch.isFetching : typedSearch.isFetching; },
    refetch: () => (isChinese() ? chineseSearch.refetch() : typedSearch.refetch()),
  };

  const recentSearches = workspaceStore((state) => state.recentSearches);
  const favorites = workspaceStore((state) => state.marketFavorites);

  createEffect(() => {
    if (!pageActive()) return;
    const requested = searchParams.provider;
    if ((requested === "modrinth" || requested === "curseforge") && typeProviders().includes(requested) && requested !== st.provider) {
      st.setProvider(requested);
    }
  });

  // Categories belong to a project type (`library` is not a shader facet). Prune
  // stale selections when the user moves between type pages so the URL never
  // carries a filter that can only produce an empty list.
  createEffect(() => {
    if (!pageActive()) return;
    if (isChinese()) {
      if (st.categories.length > 0) st.setCategories([]);
      return;
    }
    const type = viewType();
    if (!type) return;
    const valid = new Set(categoriesForType(type).map((category) => category.value));
    if (st.categories.some((category) => !valid.has(category))) {
      st.setCategories(st.categories.filter((category) => valid.has(category)));
    }
    if (type !== "shader" && st.shaderLoader !== "") st.setShaderLoader("");
  });

  // Any filter/source/type change starts a new result set.
  createEffect(() => {
    void view();
    void provider();
    void filters.loader;
    void filters.mcVersion;
    void st.categories.join("|");
    void st.sort;
    void st.shaderLoader;
    setPage(1);
  });

  // If a persisted source becomes unavailable (no API key), fall back instead
  // of rendering an empty market with no explanation.
  createEffect(() => {
    if (!pageActive()) return;
    if (!providersKnown()) return;
    const available = typeProviders();
    if (available.length > 0 && !available.includes(st.provider)) st.setProvider(available[0]!);
  });

  const changeView = (next: MarketView): void => {
    const filterType = contentTypeOf(next);
    if (filterType) {
      const valid = new Set(categoriesForType(filterType).map((category) => category.value));
      if (st.categories.some((category) => !valid.has(category))) {
        st.setCategories(st.categories.filter((category) => valid.has(category)));
      }
      if (filterType !== "mod" && filterType !== "modpack" && st.loader !== "") st.setLoader("");
      if (filterType !== "shader" && st.shaderLoader !== "") st.setShaderLoader("");
    }
    setSearchParams({ type: next === "all" ? undefined : next }, { replace: true });
  };

  const cleanQuery = (raw: string): string => {
    const value = raw.trim();
    const modrinth = value.match(/modrinth\.com\/(?:mod|modpack|resourcepack|shader|datapack|world|project)\/([^/?#]+)/i);
    if (modrinth?.[1]) return decodeURIComponent(modrinth[1]);
    const curseforge = value.match(/curseforge\.com\/minecraft\/(?:mc-mods|modpacks|texture-packs|shaders|data-packs|worlds)\/([^/?#]+)/i);
    return curseforge?.[1] ? decodeURIComponent(curseforge[1]) : value;
  };
  const submit = (raw = q()): void => {
    const value = cleanQuery(raw);
    if (!value) return;
    workspaceStore.getState().addRecentSearch(value);
    navigate(`/marketplace/search?q=${encodeURIComponent(value)}${viewType() ? `&type=${viewType()}` : ""}${provider() !== "modrinth" ? `&provider=${provider()}` : ""}`);
  };

  const uniqueHomeItems = createMemo(() => {
    const seen = new Set<string>();
    for (const item of [...(homeData()?.featured ?? []), ...(homeData()?.popular ?? []), ...(homeData()?.updated ?? [])]) {
      seen.add(item.id);
    }
    return seen.size;
  });
  const resultCount = () => (!contentReady() ? 0 : view() === "favorites" ? favorites().length : view() === "all" ? uniqueHomeItems() : search.data?.total ?? 0);
  const worldUnavailable = () => viewType() === "world" && typeProviders().length === 0;
  const homeLoading = () => !contentReady() || (!homeData() && !home.error);
  const searchLoading = () => browsing() && typeProviders().includes(provider()) && (!contentReady() || (!search.data && !search.error));
  const loading = () => (view() === "all" ? homeLoading() : searchLoading());
  let resultsRef: HTMLDivElement | undefined;
  const scrollToResults = useResultsScroll(() => resultsRef, () => search.data);
  const activeTypeLabel = () => {
    const current = view();
    return current === "all" || current === "favorites" ? "" : current === "chinese" ? "汉化" : typeLabel(current);
  };
  const refresh = (): void => {
    if (view() === "all") void home.refetch();
    else if (browsing()) void search.refetch();
  };

  const exportFavorites = (): void => {
    const payload = {
      format: "flu-market-favorites",
      version: 1,
      exportedAt: new Date().toISOString(),
      items: favorites(),
    };
    downloadText("flu-market-favorites.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    toast.success(`已导出 ${favorites().length} 个收藏项目`);
  };

  return (
    <div class="fabric-page page page--market">
      <PageHeader
        title={view() === "all" ? NAV_NAMES.market : view() === "favorites" ? "收藏夹" : view() === "chinese" ? "汉化" : activeTypeLabel()}
        description={VIEW_DESCRIPTIONS[view()]}
        meta={
          <span class="page-meta">
            <Show
              when={view() === "favorites"}
              fallback={
                <>
                  <span class="market-source"><span class="market-source__dot" />{providerLabel()}</span>
                  <span class="home-hero__dot" />
                  <Show when={!loading()} fallback={<span>正在载入</span>}>
                    <Show
                      when={view() !== "all"}
                      fallback={<><strong>{resultCount()}</strong> 个精选项目<span class="home-hero__dot" />6 类资源</>}
                    >
                      <strong>{resultCount()}</strong> 项
                    </Show>
                  </Show>
                </>
              }
            >
              <span class="market-source"><span class="market-source__dot" />本机收藏</span>
              <span class="home-hero__dot" />
              <strong>{resultCount()}</strong> 项
            </Show>
          </span>
        }
        actions={
          <Show
            when={view() === "favorites"}
            fallback={
              <Button variant="ghost" icon={<AppIcon name="refresh" size={16} />} loading={view() === "all" ? Boolean(homeData()) && home.isFetching : Boolean(search.data) && search.isFetching} onClick={refresh}>
                刷新
              </Button>
            }
          >
            <Button variant="ghost" icon={<AppIcon name="download" size={16} />} disabled={favorites().length === 0} onClick={exportFavorites}>
              导出收藏
            </Button>
          </Show>
        }
      />

      <div class="market-layout">
        <aside class="market-rail" aria-label="资源分类">
          <div class="market-rail__head">
            <span>资源分类</span>
            <small>{providers().includes("curseforge") ? "Modrinth · CurseForge" : "Modrinth"}</small>
          </div>
          <nav class="market-rail__nav">
            <For each={VIEWS}>
              {(entry) => (
                <button
                  type="button"
                  class="market-rail__item"
                  data-active={view() === entry.value || undefined}
                  aria-current={view() === entry.value ? "page" : undefined}
                  title={entry.hint}
                  onClick={() => changeView(entry.value)}
                >
                  <span class="market-rail__icon"><AppIcon name={entry.icon} size={17} /></span>
                  <span class="market-rail__text">
                    <strong>{entry.label}</strong>
                    <small>{entry.hint}</small>
                  </span>
                  <Show when={entry.value === "favorites" && favorites().length > 0}>
                    <span class="market-rail__count">{favorites().length}</span>
                  </Show>
                </button>
              )}
            </For>
          </nav>
          <div class="market-rail__foot">
            <AppIcon name="verified_user" size={13} />
            <span>安装前校验版本与加载器</span>
          </div>
        </aside>

        <div class="market-main">
          <form class="market-search" role="search" onSubmit={(event) => { event.preventDefault(); submit(); }}>
            <AppIcon name="search" size={19} class="market-search__icon" />
            <input
              type="search"
              value={q()}
              onInput={(event) => setQ(event.currentTarget.value)}
              placeholder={viewType() ? (viewType() === "mod" ? "在 Mod 中搜索…" : `在${activeTypeLabel()}中搜索…`) : "搜索 Mod、整合包、资源包…"}
              aria-label="搜索市场内容"
              autocomplete="off"
            />
            <Show when={q().trim()}>
              <button type="button" class="market-search__clear" aria-label="清空搜索" onClick={() => setQ("")}>
                <AppIcon name="close" size={14} />
              </button>
            </Show>
            <Show when={q().trim()}>
              <button type="submit" class="market-search__paste" aria-label="识别并搜索" title="粘贴 Modrinth 链接也可以搜索">
                <AppIcon name="link" size={14} />
              </button>
            </Show>
            <span class="market-search__hint">按 <Kbd>Enter</Kbd> 搜索</span>
            <Button type="submit" size="sm" variant="primary" icon={<AppIcon name="arrow_forward" size={15} />} disabled={!q().trim()}>
              搜索
            </Button>
          </form>

          <Show when={view() !== "favorites"}>
            <div class="market-sourcebar">
              <span class="market-sourcebar__label"><AppIcon name="public" size={13} />来源</span>
              <MarketProviderChips
                providers={typeProviders()}
                value={provider()}
                allowed={viewType() === "world" ? ["curseforge"] : undefined}
                onChange={(next) => {
                  st.setProvider(next);
                  setSearchParams({ provider: next === "modrinth" ? undefined : next }, { replace: true });
                }}
              />
              <Show when={viewType() === "world" && providersKnown()}>
                <span class="market-sourcebar__hint">
                  {providers().includes("curseforge") ? "世界存档来自 CurseForge" : "世界存档仅支持 CurseForge，请先配置 CURSEFORGE_API_KEY"}
                </span>
              </Show>
              <Show when={viewType() !== "world" && providersKnown() && !providers().includes("curseforge")}>
                <span class="market-sourcebar__hint">CurseForge 未配置 API Key</span>
              </Show>
            </div>
          </Show>

          <Show when={recentSearches().length > 0 && view() === "all"}>
            <div class="market-recent" role="group" aria-label="最近搜索">
              <span class="market-recent__label"><AppIcon name="history" size={13} />最近</span>
              <For each={recentSearches()}>
                {(value) => <button type="button" class="market-recent__chip" onClick={() => { setQ(value); submit(value); }}>{value}</button>}
              </For>
              <button type="button" class="market-recent__clear" onClick={() => workspaceStore.getState().clearRecentSearches()}>清除</button>
            </div>
          </Show>

          <Show when={view() === "all"}>
            <div class="market-overview-note">
              <span class="market-overview-note__icon"><AppIcon name="info" size={15} /></span>
              <span>总览展示全部资源类型。选择左侧分类后，才能按游戏版本、加载器与标签筛选。</span>
            </div>

            <div class="market-results" data-no-reveal="">
            <Show when={homeLoading()}>
              <div class="market-feeds">
                <section class="market-feed">
                  <header class="market-feed__head"><span class="market-feed__icon"><AppIcon name="star" size={16} /></span><h2>精选</h2><MarketLoadingHint active /></header>
                  <MarketGridSkeleton label="正在载入市场内容" results={false} />
                </section>
              </div>
            </Show>

            <Show when={contentReady() && home.error}>
              {(error) => <ErrorState error={error()} onRetry={() => void home.refetch()} title="无法载入市场内容" />}
            </Show>

            <Show when={contentReady() && Boolean(homeData()) && !home.error && uniqueHomeItems() === 0}>
              <EmptyState
                icon={<AppIcon name="storefront" size={26} />}
                title="市场暂时没有内容"
                description="可以稍后刷新，或直接搜索关键词。"
              />
            </Show>

            <Show when={contentReady() && uniqueHomeItems() > 0}>
              <div class="market-feeds">
                <FeedSection title="精选" hint="编辑推荐与本版本热门" icon="star" items={homeData()?.featured} />
                <Show when={restFeeds()}>
                  <FeedSection title="最热" hint="按下载量排序" icon="flame" items={homeData()?.popular} />
                  <FeedSection title="最近更新" hint="刚刚发布新版本" icon="refresh" items={homeData()?.updated} />
                </Show>
              </div>
            </Show>
            </div>
          </Show>

          <Show when={browsing()}>
            <MarketAdapterBar type={viewType() ?? "all"} />

            <div class="market-filter-panel">
              <VersionControls />
              <div class="market-filter-row">
                <span class="market-filter-row__label">加载器</span>
                <Show
                  when={loaderDriven()}
                  fallback={
                    <Show when={view() === "shader"} fallback={<span class="market-filter-row__hint">{isChinese() ? "汉化内容混合多种类型，不按加载器筛选" : "该类资源不区分 Mod 加载器"}</span>}>
                      <ShaderLoaderChips />
                      <span class="market-filter-row__hint">Iris 与 OptiFine 的着色器格式并不完全相同</span>
                    </Show>
                  }
                >
                  <LoaderChips />
                </Show>
              </div>
              <Show when={!isChinese()}>
              <div class="market-filter-row" data-filter="category">
                <span class="market-filter-row__label">分类</span>
                <CategoryChips type={viewType()} />
              </div>
              </Show>
              <div class="market-filter-row">
                <span class="market-filter-row__label">排序</span>
                <SortSelect />
                <Show when={!isChinese()}><span class="market-filter-row__hint">{providerLabel()} 的排序在空关键词下即为分类榜单</span></Show>
              </div>
              <ActiveFilterChips type={viewType() ?? "all"} />
            </div>

            <Show when={view() === "modpack"}>
              <div class="market-import-banner">
                <span class="market-import-banner__icon"><AppIcon name="package_2" size={17} /></span>
                <div class="market-import-banner__text">
                  <strong>整合包可一键安装为独立实例</strong>
                  <p>详情页一键安装会下载 .mrpack、校验并下载客户端文件，再启动正常安装；也可以导入本地整合包。</p>
                </div>
                <Button size="sm" variant="soft" icon={<AppIcon name="upload_file" size={14} />} onClick={() => navigate("/instances?import=1")}>
                  导入本地包
                </Button>
              </div>
            </Show>

            <div class="market-results" ref={resultsRef} data-no-reveal="">
            <Show when={searchLoading() || (contentReady() && (search.data?.total ?? 0) > 0)}>
              <div class="market-results-head">
                <h2>{activeTypeLabel()} · {isChinese() ? "相关项目" : "全部项目"}</h2>
                <Show when={!searchLoading()}><span>{search.data?.total ?? 0} 项</span></Show>
                <MarketLoadingHint active={searchLoading()} />
                <Badge size="sm" tone="outline">按{st.sort === "relevance" ? "相关度" : st.sort === "downloads" ? "下载量" : "更新时间"}</Badge>
              </div>
            </Show>

            <Show when={searchLoading()}>
              <MarketGridSkeleton label="正在载入市场内容" />
            </Show>

            <Show when={contentReady() && search.error}>
              {(error) => <ErrorState error={error()} onRetry={() => void search.refetch()} title={`无法载入${activeTypeLabel()}内容`} />}
            </Show>

            <Show when={worldUnavailable() && providersKnown()}>
              <EmptyState
                icon={<AppIcon name="public" size={26} />}
                title="世界存档需要 CurseForge"
                description="Modrinth 不提供世界存档类型。在后端配置 CURSEFORGE_API_KEY 后即可浏览、安装存档；也可以先导入本地整合包。"
                action={<Button variant="soft" size="sm" onClick={() => navigate("/settings")}>前往设置</Button>}
              />
            </Show>

            <Show when={!worldUnavailable()}>
              <Show when={contentReady() && Boolean(search.data) && !search.error && (search.data?.total ?? 0) === 0}>
                <EmptyState
                  icon={<AppIcon name="search_off" size={26} />}
                  title="这个筛选下没有内容"
                  description="减少分类或版本限制，或切换到其他资源类型。"
                  action={<Button variant="soft" size="sm" onClick={() => st.resetFilters()}>清除筛选条件</Button>}
                />
              </Show>
            </Show>

            <Show when={contentReady() && (search.data?.total ?? 0) > 0}>
              <div class="market-grid market-grid--results">
                <For each={search.data?.items ?? []}>{(item) => <MarketItemCard item={item} hideType={Boolean(viewType())} />}</For>
              </div>
              <MarketPager
                page={page()}
                total={search.data?.total ?? 0}
                limit={PAGE_SIZE}
                loading={search.isFetching}
                onPage={(next) => { scrollToResults(); setPage(next); }}
              />
            </Show>
            </div>
          </Show>

          <Show when={view() === "favorites"}>
            <div class="market-results" data-no-reveal="">
            <Show when={favorites().length > 0} fallback={
              <EmptyState
                icon={<AppIcon name="star" size={26} />}
                title="收藏夹还是空的"
                description="在市场卡片或详情页点星标，就会保存在这里；导出的 JSON 可在另一台机器导入工作区。"
                action={<Button variant="soft" size="sm" onClick={() => changeView("all")}>去逛市场</Button>}
              />
            }>
              <div class="market-favorites-bar">
                <span><AppIcon name="star" size={14} filled />{favorites().length} 个项目仅保存在本机</span>
                <span class="market-favorites-bar__spacer" />
                <Button size="sm" variant="ghost" icon={<AppIcon name="delete" size={14} />} onClick={() => setClearOpen(true)}>清空收藏</Button>
              </div>
              <div class="market-grid market-grid--results">
                <For each={favorites()}>{(item) => <MarketItemCard item={item} context="favorites" />}</For>
              </div>
            </Show>
            </div>
          </Show>

          <Show when={contentReady() && view() !== "favorites" && (view() === "all" ? uniqueHomeItems() > 0 : (search.data?.total ?? 0) > 0)}>
            <div class="market-foot">
              <Badge size="sm" tone="outline"><AppIcon name="info" size={11} />内容来自 {providerLabel()}</Badge>
              <span>
                {view() === "modpack"
                  ? "整合包会创建独立实例并自动开始安装。"
                  : view() === "datapack"
                    ? "数据包需要选择一个已有世界存档。"
                    : view() === "world"
                      ? "存档会作为新的世界保存到实例中。"
                      : "安装内容会写入所选实例的对应文件夹。"}
              </span>
            </div>
          </Show>
        </div>
      </div>

      <OfficialMore page="marketplace" label="内容工具" />

      <Confirm
        open={clearOpen()}
        onClose={() => setClearOpen(false)}
        title="清空市场收藏？"
        message={<p>将移除 {favorites().length} 个收藏条目；已安装到实例的内容不受影响。</p>}
        danger
        confirmText="清空"
        onConfirm={() => {
          workspaceStore.getState().clearMarketFavorites();
          setClearOpen(false);
          toast.success("收藏夹已清空");
        }}
      />
    </div>
  );
}
