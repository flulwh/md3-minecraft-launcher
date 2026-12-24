import { For, Show, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { MarketItemSummary } from "../api/types";
import { MarketItemCard, MarketItemSkeleton } from "../components/MarketItemCard";
import {
  ActiveFilterChips,
  CategoryChips,
  MarketAdapterBar,
  SortSelect,
  useMarketFilters,
} from "../components/MarketFilters";
import { AppIcon } from "../design-system/AppIcon";
import { useMarketHome } from "../hooks/queries";
import { workspaceStore } from "../stores/workspaceStore";
import { Badge, Button, EmptyState, ErrorState, Kbd, PageHeader } from "../fabrickit";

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
  const [q, setQ] = createSignal("");
  const filters = useMarketFilters();
  const recentSearches = workspaceStore((state) => state.recentSearches);
  const favorites = workspaceStore((state) => state.marketFavorites);
  const home = useMarketHome(() => ({
    mcVersion: filters.mcVersion,
    loader: filters.loader,
    categories: filters.categories,
  }));

  const cleanQuery = (raw: string): string => {
    const value = raw.trim();
    const url = value.match(/modrinth\.com\/(?:mod|modpack|resourcepack|shader|project)\/([^/?#]+)/i);
    return url?.[1] ? decodeURIComponent(url[1]) : value;
  };
  const submit = (raw = q()): void => {
    const value = cleanQuery(raw);
    if (!value) return;
    workspaceStore.getState().addRecentSearch(value);
    navigate(`/marketplace/search?q=${encodeURIComponent(value)}`);
  };
  const total = () => (home.data?.featured.length ?? 0) + (home.data?.popular.length ?? 0) + (home.data?.updated.length ?? 0);

  return (
    <div class="fabric-page page page--market">
      <PageHeader
        eyebrow="内容库"
        title="市场"
        description="浏览 Mod、整合包、资源包与光影；内容会按所选实例的游戏版本与加载器适配。"
        meta={
          <span class="page-meta">
            <span class="market-source"><span class="market-source__dot" />Modrinth</span>
            <span class="home-hero__dot" />
            <strong>{total()}</strong> 个项目
          </span>
        }
        actions={
          <Button variant="ghost" icon={<AppIcon name="refresh" size={16} />} loading={home.isFetching} onClick={() => void home.refetch()}>
            刷新
          </Button>
        }
      />

      <form class="market-search" role="search" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <AppIcon name="search" size={19} class="market-search__icon" />
        <input
          type="search"
          value={q()}
          onInput={(event) => setQ(event.currentTarget.value)}
          placeholder="搜索 Mod、整合包、资源包…"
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

      <Show when={recentSearches().length > 0}>
        <div class="market-recent" role="group" aria-label="最近搜索">
          <span class="market-recent__label"><AppIcon name="history" size={13} />最近</span>
          <For each={recentSearches()}>
            {(value) => <button type="button" class="market-recent__chip" onClick={() => { setQ(value); submit(value); }}>{value}</button>}
          </For>
          <button type="button" class="market-recent__clear" onClick={() => workspaceStore.getState().clearRecentSearches()}>清除</button>
        </div>
      </Show>

      <Show when={favorites().length > 0}>
        <section class="market-feed market-feed--saved" aria-label="市场收藏">
          <header class="market-feed__head">
            <span class="market-feed__icon"><AppIcon name="star" size={16} /></span>
            <h2>收藏夹</h2>
            <span class="market-feed__hint">保存在本机，可作为稍后安装清单</span>
            <span class="market-feed__count">{favorites().length}</span>
          </header>
          <div class="market-grid">
            <For each={favorites().slice(0, 8)}>{(item) => <MarketItemCard item={item} />}</For>
          </div>
        </section>
      </Show>

      <MarketAdapterBar />
      <ActiveFilterChips />

      <div class="market-browse">
        <span class="market-browse__label">分类</span>
        <CategoryChips />
        <span class="market-browse__spacer" />
        <SortSelect />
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

      <Show when={!home.isLoading && !home.error && total() === 0}>
        <EmptyState
          icon={<AppIcon name="storefront" size={26} />}
          title="这个筛选下没有内容"
          description="试试切换实例、清除分类筛选，或直接搜索关键词。"
        />
      </Show>

      <div class="market-feeds">
        <FeedSection title="精选" hint="编辑推荐与本版本热门" icon="star" items={home.data?.featured} />
        <FeedSection title="最热" hint="按下载量排序" icon="flame" items={home.data?.popular} />
        <FeedSection title="最近更新" hint="刚刚发布新版本" icon="refresh" items={home.data?.updated} />
      </div>

      <Show when={!home.isLoading && home.data && total() > 0}>
        <div class="market-foot">
          <Badge size="sm" tone="outline"><AppIcon name="info" size={11} />内容来自 Modrinth</Badge>
          <span>安装内容会写入所选实例的对应文件夹。</span>
        </div>
      </Show>
    </div>
  );
}
