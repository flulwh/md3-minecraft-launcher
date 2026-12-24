import { For, Show, createEffect, createSignal } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import type { MarketContentType } from "../api/types";
import { MarketItemCard, MarketItemSkeleton } from "../components/MarketItemCard";
import {
  ActiveFilterChips,
  CategoryChips,
  LoaderChips,
  SortSelect,
} from "../components/MarketFilters";
import { AppIcon } from "../design-system/AppIcon";
import { useInstances, useMarketSearch } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";
import { Badge, Button, ChipToggle, EmptyState, ErrorState, Kbd, PageHeader, Segmented, TextInput } from "../fabrickit";

function loaderEnabled(type: MarketContentType | "all"): boolean {
  return type === "all" || type === "mod" || type === "modpack";
}

const TYPE_FILTERS: { value: MarketContentType | "all"; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "mod", label: "Mod" },
  { value: "modpack", label: "整合包" },
  { value: "resourcepack", label: "资源包" },
  { value: "shader", label: "光影" },
];

function VersionControls() {
  const st = marketStore();
  const [text, setText] = createSignal("");
  const active = () => (st.clearVersion ? "all" : st.version ? "manual" : "auto");
  const submit = (value: string): void => {
    const next = value.trim();
    if (!next) return;
    st.setVersion(next);
    st.setClearVersion(false);
    setText("");
  };
  return (
    <div class="market-filter-row">
      <span class="market-filter-row__label">版本</span>
      <div class="market-chips">
        <ChipToggle active={active() === "auto"} onClick={() => { st.setClearVersion(false); st.setVersion(""); }}>随实例</ChipToggle>
        <ChipToggle active={active() === "all"} onClick={() => { st.setClearVersion(true); st.setVersion(""); }}>全部版本</ChipToggle>
        <Show when={active() === "manual" && st.version}>
          <ChipToggle active onClick={() => { st.setVersion(""); st.setClearVersion(true); }} title="移除手动版本">
            手动 · {st.version} <AppIcon name="close" size={11} />
          </ChipToggle>
        </Show>
      </div>
      <TextInput
        class="market-version-input"
        size="sm"
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        onBlur={() => submit(text())}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            submit(text());
            event.currentTarget.blur();
          }
        }}
        placeholder={st.version || "输入版本，如 1.20.1"}
        aria-label="手动指定游戏版本"
      />
    </div>
  );
}

export function MarketSearchPage() {
  const [sp, setSp] = useSearchParams<{ q?: string; type?: string }>();
  const q = () => (typeof sp.q === "string" ? sp.q : "") ?? "";
  const type = (): MarketContentType | undefined => {
    const t = typeof sp.type === "string" ? sp.type : undefined;
    return t === "mod" || t === "modpack" || t === "resourcepack" || t === "shader" ? t : undefined;
  };
  const activeType = (): MarketContentType | "all" => type() ?? "all";
  const [input, setInput] = createSignal(q());
  createEffect(() => setInput(q()));
  const st = marketStore();
  const instancesQuery = useInstances();
  const instance = () => instancesQuery.data?.find((i) => i.id === st.instanceId);
  const filters = {
    get loader(): string | undefined {
      if (st.loader !== "") return st.loader;
      if (!loaderEnabled(activeType())) return undefined;
      const inst = instance();
      return inst && inst.loader !== "vanilla" ? inst.loader : undefined;
    },
    get mcVersion(): string | undefined {
      if (st.clearVersion) return st.version || undefined;
      return st.version || instance()?.minecraftVersion || undefined;
    },
    get categories(): string[] {
      return st.categories;
    },
    get sort() {
      return st.sort;
    },
  };
  const search = useMarketSearch(() => ({
    q: q(),
    ...(activeType() !== "all" ? { type: activeType() as MarketContentType } : {}),
    loader: filters.loader,
    mcVersion: filters.mcVersion,
    categories: filters.categories,
    index: filters.sort,
    limit: 24,
  }));

  const changeType = (next: MarketContentType | "all"): void => {
    setSp({ q: q() || undefined, type: next === "all" ? undefined : next });
  };

  return (
    <div class="fabric-page page page--market">
      <PageHeader
        eyebrow="搜索结果"
        title={q() ? `“${q()}”` : "搜索"}
        description="匹配结果会结合实例的版本、加载器与所选分类。"
        meta={
          <span class="page-meta">
            <strong>{search.data?.length ?? 0}</strong> 个结果
            <span class="home-hero__dot" />
            <span class="market-source"><span class="market-source__dot" />Modrinth</span>
          </span>
        }
        actions={
          <Button variant="ghost" icon={<AppIcon name="refresh" size={16} />} loading={search.isFetching} onClick={() => void search.refetch()}>
            刷新
          </Button>
        }
      />

      <form
        class="market-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (input().trim()) setSp({ q: input().trim(), type: type() });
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
        <Segmented options={TYPE_FILTERS.map((f) => ({ value: f.value, label: f.label }))} value={activeType()} onChange={changeType} ariaLabel="内容类型" size="sm" />
        <span class="market-typebar__hint">
          {loaderEnabled(activeType()) ? "Mod / 整合包会按加载器过滤" : "资源包与光影不区分加载器"}
        </span>
      </div>

      <ActiveFilterChips type={activeType()} />

      <div class="market-filter-panel">
        <div class="market-filter-row">
          <span class="market-filter-row__label">加载器</span>
          <Show
            when={loaderEnabled(activeType())}
            fallback={<span class="market-filter-row__hint">加载器仅适用于 Mod / 整合包</span>}
          >
            <LoaderChips />
          </Show>
        </div>
        <VersionControls />
        <div class="market-filter-row">
          <span class="market-filter-row__label">分类</span>
          <CategoryChips />
        </div>
        <div class="market-filter-row">
          <span class="market-filter-row__label">排序</span>
          <SortSelect />
        </div>
      </div>

      <Show when={search.isLoading}>
        <div class="market-grid market-grid--results" aria-busy="true">
          <For each={[0, 1, 2, 3, 4, 5]}>{() => <MarketItemSkeleton />}</For>
        </div>
      </Show>

      <Show when={search.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void search.refetch()} title="搜索失败" />}
      </Show>

      <Show when={!search.isLoading && !search.error && search.data?.length === 0}>
        <EmptyState
          icon={<AppIcon name="search_off" size={26} />}
          title="没有找到相关项目"
          description="换个关键词、内容类型，或减少过滤条件再试试。"
          action={<Button variant="soft" size="sm" onClick={() => { st.resetFilters(); }}>清除筛选条件</Button>}
        />
      </Show>

      <Show when={(search.data?.length ?? 0) > 0}>
        <div class="market-results-head">
          <h2>{activeType() === "all" ? "全部结果" : `${TYPE_FILTERS.find((f) => f.value === activeType())?.label}结果`}</h2>
          <span>{search.data!.length} 项</span>
          <Badge size="sm" tone="outline">按{st.sort === "relevance" ? "相关度" : st.sort === "downloads" ? "下载量" : "更新时间"}</Badge>
        </div>
        <div class="market-grid market-grid--results">
          <For each={search.data ?? []}>{(item) => <MarketItemCard item={item} />}</For>
        </div>
      </Show>
    </div>
  );
}
