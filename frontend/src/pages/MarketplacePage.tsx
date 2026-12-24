import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useNavigate, useSearchParams } from "@solidjs/router";
import type { MarketContentType, MarketItemSummary } from "../api/types";
import { MarketItemCard, MarketItemSkeleton, typeLabel } from "../components/MarketItemCard";
import {
  ActiveFilterChips,
  CategoryChips,
  LoaderChips,
  MarketAdapterBar,
  SortSelect,
  VersionControls,
  categoriesForType,
  useMarketFilters,
} from "../components/MarketFilters";
import { AppIcon } from "../design-system/AppIcon";
import { useMarketHome, useMarketSearch } from "../hooks/queries";
import { downloadText } from "../lib/toolkit";
import { marketStore } from "../stores/marketStore";
import { toast } from "../stores/toastStore";
import { workspaceStore } from "../stores/workspaceStore";
import { Badge, Button, Confirm, EmptyState, ErrorState, Kbd, PageHeader } from "../fabrickit";

type MarketView = MarketContentType | "all" | "favorites";

const VIEWS: { value: MarketView; label: string; hint: string; icon: string }[] = [
  { value: "all", label: "全部资源", hint: "总览与推荐", icon: "storefront" },
  { value: "mod", label: "Mod", hint: "玩法、优化与前置", icon: "extension" },
  { value: "modpack", label: "整合包", hint: "整套玩法与配置", icon: "package_2" },
  { value: "resourcepack", label: "资源包", hint: "材质、声音与字体", icon: "palette" },
  { value: "shader", label: "光影", hint: "画面风格与性能", icon: "sparkles" },
  { value: "favorites", label: "收藏夹", hint: "本机稍后安装清单", icon: "star" },
];

const TYPE_VIEWS: MarketContentType[] = ["mod", "modpack", "resourcepack", "shader"];

const VIEW_DESCRIPTIONS: Record<MarketView, string> = {
  all: "一个入口浏览 Mod、整合包、资源包与光影；进入具体分类后按版本、加载器与标签挑选。",
  mod: "玩法、优化、库与工具 Mod；会按所选实例的加载器与游戏版本适配。",
  modpack: "成组的 Mod、配置与任务线。市场目前支持查看与获取文件，再导入为本地实例。",
  resourcepack: "材质、声音与字体资源包，不区分 Mod 加载器，只校验游戏版本。",
  shader: "光影包需要 Iris 或 OptiFine 才能生效；可按画风与性能档位筛选。",
  favorites: "收藏保存在本机，可导出为 JSON 带到另一台机器；它不是云端账号收藏。",
};

function isType(value: MarketView): value is MarketContentType {
  return value !== "all" && value !== "favorites";
}

function parseView(raw: string | undefined): MarketView {
  return raw === "mod" || raw === "modpack" || raw === "resourcepack" || raw === "shader" || raw === "favorites"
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
  const [searchParams, setSearchParams] = useSearchParams<{ type?: string }>();
  const [q, setQ] = createSignal("");
  const [clearOpen, setClearOpen] = createSignal(false);
  const view = (): MarketView => parseView(typeof searchParams.type === "string" ? searchParams.type : undefined);
  const viewType = (): MarketContentType | undefined => {
    const current = view();
    return isType(current) ? current : undefined;
  };
  const loaderDriven = () => view() === "mod" || view() === "modpack";

  const filters = useMarketFilters(viewType());
  const home = useMarketHome(
    () => ({ mcVersion: filters.mcVersion }),
    () => view() === "all",
  );
  const search = useMarketSearch(() => ({
    q: "",
    ...(viewType() ? { type: viewType() } : {}),
    ...(loaderDriven() && filters.loader ? { loader: filters.loader } : {}),
    ...(filters.mcVersion ? { mcVersion: filters.mcVersion } : {}),
    ...(viewType() && filters.categories.length > 0
      ? { categories: filters.categories.filter((category) => categoriesForType(viewType()).some((entry) => entry.value === category)) }
      : {}),
    index: filters.sort,
    limit: 30,
  }));

  const recentSearches = workspaceStore((state) => state.recentSearches);
  const favorites = workspaceStore((state) => state.marketFavorites);
  const st = marketStore();

  // Categories belong to a project type (`library` is not a shader facet). Prune
  // stale selections when the user moves between type pages so the URL never
  // carries a filter that can only produce an empty list.
  createEffect(() => {
    const type = viewType();
    if (!type) return;
    const valid = new Set(categoriesForType(type).map((category) => category.value));
    if (st.categories.some((category) => !valid.has(category))) {
      st.setCategories(st.categories.filter((category) => valid.has(category)));
    }
  });

  const changeView = (next: MarketView): void => {
    if (next !== "favorites" && next !== "all") {
      const valid = new Set(categoriesForType(next).map((category) => category.value));
      if (st.categories.some((category) => !valid.has(category))) {
        st.setCategories(st.categories.filter((category) => valid.has(category)));
      }
      if (next !== "mod" && next !== "modpack" && st.loader !== "") st.setLoader("");
    }
    setSearchParams({ type: next === "all" ? undefined : next }, { replace: true });
  };

  const cleanQuery = (raw: string): string => {
    const value = raw.trim();
    const url = value.match(/modrinth\.com\/(?:mod|modpack|resourcepack|shader|project)\/([^/?#]+)/i);
    return url?.[1] ? decodeURIComponent(url[1]) : value;
  };
  const submit = (raw = q()): void => {
    const value = cleanQuery(raw);
    if (!value) return;
    workspaceStore.getState().addRecentSearch(value);
    navigate(`/marketplace/search?q=${encodeURIComponent(value)}${viewType() ? `&type=${viewType()}` : ""}`);
  };

  const uniqueHomeItems = createMemo(() => {
    const seen = new Set<string>();
    for (const item of [...(home.data?.featured ?? []), ...(home.data?.popular ?? []), ...(home.data?.updated ?? [])]) {
      seen.add(item.id);
    }
    return seen.size;
  });
  const resultCount = () => (view() === "favorites" ? favorites().length : view() === "all" ? uniqueHomeItems() : search.data?.length ?? 0);
  const activeTypeLabel = () => {
    const current = view();
    return current === "all" || current === "favorites" ? "" : typeLabel(current);
  };
  const refresh = (): void => {
    if (view() === "all") void home.refetch();
    else if (viewType()) void search.refetch();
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
        eyebrow="内容库"
        title={view() === "all" ? "市场" : view() === "favorites" ? "收藏夹" : activeTypeLabel()}
        description={VIEW_DESCRIPTIONS[view()]}
        meta={
          <span class="page-meta">
            <Show
              when={view() === "favorites"}
              fallback={
                <>
                  <span class="market-source"><span class="market-source__dot" />Modrinth</span>
                  <span class="home-hero__dot" />
                  <Show
                    when={view() !== "all"}
                    fallback={<><strong>{resultCount()}</strong> 个精选项目<span class="home-hero__dot" />4 类资源</>}
                  >
                    <strong>{resultCount()}</strong> 项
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
              <Button variant="ghost" icon={<AppIcon name="refresh" size={16} />} loading={view() === "all" ? home.isFetching : search.isFetching} onClick={refresh}>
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
            <small>Modrinth</small>
          </div>
          <nav class="market-rail__nav">
            <For each={VIEWS}>
              {(entry) => (
                <button
                  type="button"
                  class="market-rail__item"
                  data-active={view() === entry.value || undefined}
                  aria-current={view() === entry.value ? "page" : undefined}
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
              placeholder={viewType() ? `在${activeTypeLabel()}中搜索…` : "搜索 Mod、整合包、资源包…"}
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

            <Show when={home.isLoading}>
              <div class="market-feeds" aria-busy="true" aria-label="正在载入市场内容">
                <section class="market-feed">
                  <header class="market-feed__head"><span class="market-feed__icon"><AppIcon name="star" size={16} /></span><h2>精选</h2></header>
                  <div class="market-grid">
                    <For each={[0, 1, 2, 3]}>{() => <MarketItemSkeleton />}</For>
                  </div>
                </section>
              </div>
            </Show>

            <Show when={home.error}>
              {(error) => <ErrorState error={error()} onRetry={() => void home.refetch()} title="无法载入市场内容" />}
            </Show>

            <Show when={!home.isLoading && !home.error && uniqueHomeItems() === 0}>
              <EmptyState
                icon={<AppIcon name="storefront" size={26} />}
                title="市场暂时没有内容"
                description="可以稍后刷新，或直接搜索关键词。"
              />
            </Show>

            <div class="market-feeds">
              <FeedSection title="精选" hint="编辑推荐与本版本热门" icon="star" items={home.data?.featured} />
              <FeedSection title="最热" hint="按下载量排序" icon="flame" items={home.data?.popular} />
              <FeedSection title="最近更新" hint="刚刚发布新版本" icon="refresh" items={home.data?.updated} />
            </div>
          </Show>

          <Show when={viewType()}>
            <MarketAdapterBar type={viewType()} />
            <ActiveFilterChips type={viewType()} />

            <div class="market-filter-panel">
              <VersionControls />
              <Show
                when={loaderDriven()}
                fallback={<div class="market-filter-row"><span class="market-filter-row__label">加载器</span><span class="market-filter-row__hint">该类资源不区分 Mod 加载器</span></div>}
              >
                <div class="market-filter-row">
                  <span class="market-filter-row__label">加载器</span>
                  <LoaderChips />
                </div>
              </Show>
              <div class="market-filter-row">
                <span class="market-filter-row__label">分类</span>
                <CategoryChips type={viewType()} />
              </div>
              <div class="market-filter-row">
                <span class="market-filter-row__label">排序</span>
                <SortSelect />
                <span class="market-filter-row__hint">Modrinth 的排序在空关键词下即为分类榜单</span>
              </div>
            </div>

            <Show when={view() === "modpack"}>
              <div class="market-import-banner">
                <span class="market-import-banner__icon"><AppIcon name="package_2" size={17} /></span>
                <div class="market-import-banner__text">
                  <strong>整合包要作为新实例导入</strong>
                  <p>市场暂不支持把整合包直接塞进已有实例。下载 .mrpack 后从实例页导入；仅含覆盖文件的整合包可直接完成导入。</p>
                </div>
                <Button size="sm" variant="soft" icon={<AppIcon name="upload_file" size={14} />} onClick={() => navigate("/instances?import=1")}>
                  导入整合包
                </Button>
              </div>
            </Show>

            <Show when={search.isLoading}>
              <div class="market-grid market-grid--results" aria-busy="true">
                <For each={[0, 1, 2, 3, 4, 5]}>{() => <MarketItemSkeleton />}</For>
              </div>
            </Show>

            <Show when={search.error}>
              {(error) => <ErrorState error={error()} onRetry={() => void search.refetch()} title={`无法载入${activeTypeLabel()}内容`} />}
            </Show>

            <Show when={!search.isLoading && !search.error && (search.data?.length ?? 0) === 0}>
              <EmptyState
                icon={<AppIcon name="search_off" size={26} />}
                title="这个筛选下没有内容"
                description="减少分类或版本限制，或切换到其他资源类型。"
                action={<Button variant="soft" size="sm" onClick={() => st.resetFilters()}>清除筛选条件</Button>}
              />
            </Show>

            <Show when={(search.data?.length ?? 0) > 0}>
              <div class="market-results-head">
                <h2>{activeTypeLabel()} · 全部项目</h2>
                <span>{search.data!.length} 项</span>
                <Badge size="sm" tone="outline">按{st.sort === "relevance" ? "相关度" : st.sort === "downloads" ? "下载量" : "更新时间"}</Badge>
              </div>
              <div class="market-grid market-grid--results">
                <For each={search.data ?? []}>{(item) => <MarketItemCard item={item} />}</For>
              </div>
            </Show>
          </Show>

          <Show when={view() === "favorites"}>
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
          </Show>

          <Show when={view() !== "favorites" && (view() === "all" ? uniqueHomeItems() > 0 : (search.data?.length ?? 0) > 0)}>
            <div class="market-foot">
              <Badge size="sm" tone="outline"><AppIcon name="info" size={11} />内容来自 Modrinth</Badge>
              <span>{view() === "modpack" ? "整合包需先下载并导入为实例。" : "安装内容会写入所选实例的对应文件夹。"}</span>
            </div>
          </Show>
        </div>
      </div>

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
