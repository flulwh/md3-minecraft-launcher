import { For, Show, createEffect, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { usePageActive, usePageSearchParams } from "../layout/KeepAlivePages";
import type { MarketContentType, MarketProviderId } from "../api/types";
import { MarketGridSkeleton, MarketItemCard } from "../components/MarketItemCard";
import { settledData } from "../components/downloadListLayout";
import {
  ActiveFilterChips,
  CategoryChips,
  LoaderChips,
  MarketLoadingHint,
  MarketPager,
  MarketProviderChips,
  ShaderLoaderChips,
  SortSelect,
  VersionControls,
  categoriesForType,
  useResultsScroll,
} from "../components/MarketFilters";
import { AppIcon } from "../design-system/AppIcon";
import { useAfterPaint } from "../hooks/useAfterPaint";
import { useInstances, useMarketProviders, useMarketSearch } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";
import { Badge, Button, EmptyState, ErrorState, Kbd, PageHeader, Segmented } from "../fabrickit";

function loaderEnabled(type: MarketContentType | "all"): boolean {
  return type === "mod" || type === "modpack";
}

const TYPE_FILTERS: { value: MarketContentType | "all"; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "mod", label: "Mod" },
  { value: "modpack", label: "整合包" },
  { value: "resourcepack", label: "资源包" },
  { value: "shader", label: "光影" },
  { value: "datapack", label: "数据包" },
  { value: "world", label: "存档" },
];

const TYPE_OPTIONS = TYPE_FILTERS.map((f) => ({ value: f.value, label: f.label }));
const FALLBACK_PROVIDERS: MarketProviderId[] = ["modrinth"];

export function MarketSearchPage() {
  const navigate = useNavigate();
  const pageActive = usePageActive();
  const fetchReady = useAfterPaint(pageActive);
  const [sp, setSp] = usePageSearchParams<{ q?: string; type?: string; provider?: string }>();
  const q = () => (typeof sp.q === "string" ? sp.q : "") ?? "";
  const type = (): MarketContentType | undefined => {
    const t = typeof sp.type === "string" ? sp.type : undefined;
    return t === "mod" || t === "modpack" || t === "resourcepack" || t === "shader" || t === "datapack" || t === "world" ? t : undefined;
  };
  const provider = (): MarketProviderId => (sp.provider === "curseforge" ? "curseforge" : "modrinth");
  const activeType = (): MarketContentType | "all" => type() ?? "all";
  const [input, setInput] = createSignal(q());
  const [page, setPage] = createSignal(1);
  const PAGE_SIZE = 24;
  createEffect(() => setInput(q()));
  const st = marketStore();
  const providersQ = useMarketProviders(fetchReady);
  const providers = () => settledData(providersQ) ?? FALLBACK_PROVIDERS;
  const providersKnown = () => Boolean(settledData(providersQ) || providersQ.error);
  // Modrinth has no "world" project type; saves are sourced from CurseForge.
  const typeProviders = (): MarketProviderId[] =>
    activeType() === "world" ? providers().filter((id) => id === "curseforge") : providers();
  const activeProvider = () => (typeProviders().includes(provider()) ? provider() : typeProviders()[0] ?? provider());
  const instancesQuery = useInstances();
  const instance = () => settledData(instancesQuery)?.find((i) => i.id === st.instanceId);
  const filters = {
    get loader(): string | undefined {
      if (!loaderEnabled(activeType())) return undefined;
      if (st.loader !== "") return st.loader;
      const inst = instance();
      return inst && inst.loader !== "vanilla" ? inst.loader : undefined;
    },
    get mcVersion(): string | undefined {
      if (st.clearVersion) return st.version || undefined;
      return st.version || instance()?.minecraftVersion || undefined;
    },
    get categories(): string[] {
      const valid = new Set(categoriesForType(activeType()).map((category) => category.value));
      return st.categories.filter((category) => valid.has(category));
    },
    get sort() {
      return st.sort;
    },
    get shaderLoader() {
      return activeType() === "shader" && st.shaderLoader ? st.shaderLoader : undefined;
    },
  };
  const search = useMarketSearch(() => ({
    q: q(),
    provider: activeProvider(),
    ...(activeType() !== "all" ? { type: activeType() as MarketContentType } : {}),
    loader: filters.loader,
    mcVersion: filters.mcVersion,
    categories: filters.categories,
    ...(filters.shaderLoader ? { shaderLoader: filters.shaderLoader } : {}),
    index: filters.sort,
    offset: (page() - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  }), () => typeProviders().includes(activeProvider()) && fetchReady());

  const data = () => settledData(search);
  const worldUnavailable = () => activeType() === "world" && typeProviders().length === 0;
  const loading = () => (q().trim().length > 0 || Boolean(type())) && typeProviders().includes(activeProvider()) && !data() && !search.error;
  let resultsRef: HTMLDivElement | undefined;
  const scrollToResults = useResultsScroll(() => resultsRef, () => data());

  // A facet chosen on one type page must not silently survive on a type that
  // does not define it, or the results become unexplainably empty.
  createEffect(() => {
    // Hidden keep-alive pages must not rewrite the filters of the visible page.
    if (!pageActive()) return;
    const valid = new Set(categoriesForType(activeType()).map((category) => category.value));
    if (st.categories.some((category) => !valid.has(category))) {
      st.setCategories(st.categories.filter((category) => valid.has(category)));
    }
    if (!loaderEnabled(activeType()) && st.loader !== "") st.setLoader("");
    if (activeType() !== "shader" && st.shaderLoader !== "") st.setShaderLoader("");
  });

  // World saves only exist on CurseForge; keep the persisted source in sync so
  // returning to another type does not silently flip providers.
  createEffect(() => {
    if (!pageActive()) return;
    if (activeType() === "world" && providers().includes("curseforge") && st.provider !== "curseforge") {
      st.setProvider("curseforge");
    }
  });

  createEffect(() => {
    void q();
    void activeType();
    void activeProvider();
    void filters.loader;
    void filters.mcVersion;
    void st.categories.join("|");
    void st.sort;
    void st.shaderLoader;
    setPage(1);
  });

  const changeType = (next: MarketContentType | "all"): void => {
    setSp({ q: q() || undefined, type: next === "all" ? undefined : next, provider: activeProvider() !== "modrinth" ? activeProvider() : undefined });
  };
  const changeProvider = (next: MarketProviderId): void => {
    st.setProvider(next);
    setSp({ q: q() || undefined, type: type(), provider: next !== "modrinth" ? next : undefined });
  };

  return (
    <div class="fabric-page page page--market">
      <PageHeader
        title={q() ? `搜索“${q()}”` : "搜索市场"}
        description="匹配结果会结合实例的版本、加载器与所选分类。"
        meta={
          <span class="page-meta">
            <Show when={!loading()} fallback={<span>正在载入</span>}><strong>{data()?.total ?? 0}</strong> 个结果</Show>
            <span class="home-hero__dot" />
            <span class="market-source"><span class="market-source__dot" />{activeProvider() === "curseforge" ? "CurseForge" : "Modrinth"}</span>
          </span>
        }
        actions={
          <Button variant="ghost" icon={<AppIcon name="refresh" size={16} />} loading={Boolean(data()) && search.isFetching} onClick={() => void search.refetch()}>
            刷新
          </Button>
        }
      />

      <form
        class="market-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (input().trim()) setSp({ q: input().trim(), type: type(), provider: activeProvider() !== "modrinth" ? activeProvider() : undefined });
        }}
      >
        <AppIcon name="search" size={19} class="market-search__icon" />
        <input
          type="search"
          value={input()}
          onInput={(event) => setInput(event.currentTarget.value)}
          placeholder="搜索 Mod、整合包、资源包…"
          aria-label="搜索市场内容"
          autocomplete="off"
        />
        <Show when={input().trim()}>
          <button type="button" class="market-search__clear" aria-label="清空搜索" onClick={() => setInput("")}>
            <AppIcon name="close" size={14} />
          </button>
        </Show>
        <span class="market-search__hint">按 <Kbd>Enter</Kbd> 搜索</span>
        <Button type="submit" size="sm" variant="primary" icon={<AppIcon name="arrow_forward" size={15} />} disabled={!input().trim()}>
          搜索
        </Button>
      </form>

      <div class="market-typebar">
        <Segmented options={TYPE_OPTIONS} value={activeType()} onChange={changeType} ariaLabel="内容类型" size="sm" />
        <span class="market-typebar__hint">
          {loaderEnabled(activeType()) ? "Mod / 整合包会按加载器过滤" : "资源包、光影、数据包与存档不区分 Mod 加载器"}
        </span>
      </div>

      <div class="market-sourcebar">
        <span class="market-sourcebar__label"><AppIcon name="public" size={13} />来源</span>
        <MarketProviderChips
          providers={typeProviders()}
          value={activeProvider()}
          allowed={activeType() === "world" ? ["curseforge"] : undefined}
          onChange={changeProvider}
        />
        <Show when={activeType() === "world" && providersKnown()}>
          <span class="market-sourcebar__hint">
            {providers().includes("curseforge") ? "世界存档来自 CurseForge" : "世界存档仅支持 CurseForge，请先配置 CURSEFORGE_API_KEY"}
          </span>
        </Show>
        <Show when={activeType() !== "world" && providersKnown() && !providers().includes("curseforge")}>
          <span class="market-sourcebar__hint">CurseForge 未配置 API Key</span>
        </Show>
      </div>

      <div class="market-filter-panel">
        <VersionControls />
        <div class="market-filter-row">
          <span class="market-filter-row__label">加载器</span>
          <Show
            when={loaderEnabled(activeType())}
            fallback={<Show when={activeType() === "shader"} fallback={<span class="market-filter-row__hint">加载器仅适用于 Mod / 整合包</span>}><ShaderLoaderChips /></Show>}
          >
            <LoaderChips />
          </Show>
        </div>
        <div class="market-filter-row" data-filter="category">
          <span class="market-filter-row__label">分类</span>
          <CategoryChips type={activeType()} />
        </div>
        <div class="market-filter-row">
          <span class="market-filter-row__label">排序</span>
          <SortSelect />
        </div>
        <ActiveFilterChips type={activeType()} />
      </div>

      <div class="market-results" ref={resultsRef} data-no-reveal="">
      <Show when={loading() || (data()?.total ?? 0) > 0}>
        <div class="market-results-head">
          <h2>{activeType() === "all" ? "全部结果" : `${TYPE_FILTERS.find((f) => f.value === activeType())?.label}结果`}</h2>
          <Show when={!loading()}><span>{data()?.total ?? 0} 项</span></Show>
          <MarketLoadingHint active={loading()} />
          <Badge size="sm" tone="outline">按{st.sort === "relevance" ? "相关度" : st.sort === "downloads" ? "下载量" : "更新时间"}</Badge>
        </div>
      </Show>

      <Show when={loading()}>
        <MarketGridSkeleton label="正在载入搜索结果" />
      </Show>

      <Show when={search.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void search.refetch()} title="搜索失败" />}
      </Show>

      <Show when={worldUnavailable() && providersKnown()}>
        <EmptyState
          icon={<AppIcon name="public" size={26} />}
          title="世界存档需要 CurseForge"
          description="Modrinth 不提供世界存档类型。在后端配置 CURSEFORGE_API_KEY 后即可搜索并安装存档。"
          action={<Button variant="soft" size="sm" onClick={() => navigate("/settings")}>前往设置</Button>}
        />
      </Show>

      <Show when={!worldUnavailable() && !search.error && !data() && !(q().trim().length > 0 || Boolean(type()))}>
        <EmptyState
          icon={<AppIcon name="search" size={26} />}
          title="输入关键词开始搜索"
          description="也可以直接选择上方的内容类型来浏览。"
        />
      </Show>

      <Show when={!worldUnavailable() && !search.error && (data()?.total ?? 0) === 0 && Boolean(data())}>
        <EmptyState
          icon={<AppIcon name="search_off" size={26} />}
          title="没有找到相关项目"
          description="换个关键词、内容类型，或减少过滤条件再试试。"
          action={<Button variant="soft" size="sm" onClick={() => { st.resetFilters(); }}>清除筛选条件</Button>}
        />
      </Show>

      <Show when={(data()?.total ?? 0) > 0}>
        <div class="market-grid market-grid--results">
          <For each={data()?.items ?? []}>{(item) => <MarketItemCard item={item} hideType={Boolean(type())} />}</For>
        </div>
        <MarketPager
          page={page()}
          total={data()?.total ?? 0}
          limit={PAGE_SIZE}
          loading={search.isFetching}
          onPage={(next) => { scrollToResults(); setPage(next); }}
        />
      </Show>
      </div>
    </div>
  );
}
