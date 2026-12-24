import { For, Show, createMemo } from "solid-js";
import type { MarketContentType, MarketSortIndex } from "../api/types";
import { useInstances } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";
import { AppIcon } from "../design-system/AppIcon";
import { Badge, Button, ChipToggle, Select } from "../fabrickit";

export interface EffectiveMarketFilters {
  instanceId: string | null;
  loader?: string;
  mcVersion?: string;
  categories: string[];
  sort: MarketSortIndex;
}

/** Loaders usable as Modrinth `categories` facets; '' = "auto (follow the instance)". */
const LOADER_CATEGORIES: string[] = ["", "fabric", "forge", "quilt", "neoforge"];

/** Modrinth content categories shown as filter chips. */
export const MARKET_CATEGORIES: { value: string; label: string }[] = [
  { value: "adventure", label: "冒险" },
  { value: "combat", label: "战斗" },
  { value: "optimization", label: "性能优化" },
  { value: "library", label: "库/前置" },
  { value: "technology", label: "科技" },
  { value: "magic", label: "魔法" },
  { value: "decoration", label: "装饰" },
  { value: "storage", label: "存储" },
  { value: "transportation", label: "交通" },
  { value: "movement", label: "移动" },
  { value: "armor", label: "装备" },
  { value: "food", label: "食物" },
  { value: "mechanisms", label: "机械" },
  { value: "worldgen", label: "世界生成" },
  { value: "multiplatform", label: "多平台" },
];

const SORT_OPTIONS: { value: MarketSortIndex; label: string }[] = [
  { value: "relevance", label: "相关度" },
  { value: "downloads", label: "下载量" },
  { value: "updated", label: "最近更新" },
];

/**
 * Derives the active market browsing context from the selected instance plus any
 * manual overrides. `type` gates whether the loader facet applies (mods/modpacks
 * carry a loader; resource/shader packs do not).
 */
export function useMarketFilters(type?: MarketContentType | "all"): EffectiveMarketFilters {
  const st = marketStore();
  const instancesQuery = useInstances();

  const instance = () => instancesQuery.data?.find((i) => i.id === st.instanceId);

  const loaderDriven = type === "mod" || type === "modpack" || type === undefined || type === "all";
  const autoLoader = () => {
    const inst = instance();
    return inst && inst.loader !== "vanilla" ? inst.loader : undefined;
  };
  const loader = (): string => (st.loader !== "" ? st.loader : loaderDriven ? autoLoader() ?? "" : "");

  const mcVersion = (): string | undefined => {
    if (st.clearVersion) return st.version || undefined;
    return st.version || instance()?.minecraftVersion || undefined;
  };

  return {
    get instanceId() {
      return instance()?.id ?? null;
    },
    get loader() {
      return loader() || undefined;
    },
    get mcVersion() {
      return mcVersion();
    },
    get categories() {
      return st.categories;
    },
    get sort() {
      return st.sort;
    },
  };
}

/** "Browse for an instance" adapter: one place that explains what scopes the feed. */
export function MarketAdapterBar() {
  const st = marketStore();
  const instancesQuery = useInstances();
  const filters = useMarketFilters();
  const selected = () => instancesQuery.data?.find((i) => i.id === st.instanceId);
  const scoped = () => Boolean(filters.loader || filters.mcVersion || st.categories.length > 0);

  return (
    <div class="market-adapter">
      <span class="market-adapter__icon" aria-hidden="true"><AppIcon name="link" size={16} /></span>
      <div class="market-adapter__picker">
        <span class="market-adapter__label">适配实例</span>
        <Select
          class="market-adapter__select"
          value={st.instanceId ?? ""}
          onChange={(value) => st.setInstance(value ? value : null)}
          ariaLabel="选择适配实例"
          options={[
            { value: "", label: "不关联实例（浏览全部）" },
            ...(instancesQuery.data ?? []).map((i) => ({ value: i.id, label: i.name })),
          ]}
        />
      </div>
      <div class="market-adapter__context">
        <Show
          when={selected()}
          fallback={<span class="market-adapter__hint">选一个本地实例，内容会自动适配游戏版本与加载器。</span>}
        >
          {(instance) => (
            <>
              <Badge size="sm" tone="accent"><AppIcon name="sports_esports" size={11} />{instance().name}</Badge>
              <Show when={filters.mcVersion}><Badge size="sm" tone="outline">MC {filters.mcVersion}</Badge></Show>
              <Show when={filters.loader}><Badge size="sm" tone="outline">{filters.loader}</Badge></Show>
            </>
          )}
        </Show>
      </div>
      <Show when={scoped()}>
        <Button size="sm" variant="ghost" icon={<AppIcon name="restore" size={14} />} onClick={st.resetFilters}>重置筛选</Button>
      </Show>
    </div>
  );
}

export function SortSelect() {
  const st = marketStore();
  return (
    <Select
      class="market-sort"
      size="sm"
      value={st.sort}
      onChange={(value) => st.setSort(value as MarketSortIndex)}
      ariaLabel="排序方式"
      options={SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
    />
  );
}

export function LoaderChips(props: { disabled?: boolean }) {
  const st = marketStore();
  return (
    <div class="market-chips" role="group" aria-label="加载器筛选">
      <For each={LOADER_CATEGORIES}>
        {(loader) => (
          <ChipToggle active={st.loader === loader} disabled={props.disabled} onClick={() => st.setLoader(loader)}>
            {loader === "" ? "随实例" : loader}
          </ChipToggle>
        )}
      </For>
    </div>
  );
}

/** Multi-select Modrinth `categories` facet, each chip togglable. */
export function CategoryChips() {
  const st = marketStore();
  return (
    <div class="market-chips" role="group" aria-label="分类筛选">
      <For each={MARKET_CATEGORIES}>
        {(category) => (
          <ChipToggle active={st.categories.includes(category.value)} onClick={() => st.toggleCategory(category.value)}>
            {category.label}
          </ChipToggle>
        )}
      </For>
    </div>
  );
}

/**
 * Summarizes the active filter context as individually-removable tags, so the
 * user can see exactly what is scoping the results and drop one at a time.
 */
export function ActiveFilterChips(props: { type?: MarketContentType | "all" }) {
  const st = marketStore();
  const filters = useMarketFilters(props.type);

  const tags = createMemo<{ key: string; label: string; onDelete?: () => void }[]>(() => {
    const list: { key: string; label: string; onDelete?: () => void }[] = [];
    if (filters.mcVersion)
      list.push({
        key: "mc",
        label: `版本 · ${filters.mcVersion}`,
        onDelete: () => {
          st.setClearVersion(true);
          st.setVersion("");
        },
      });
    // If filtering by loader: manual override wins; otherwise show the inherited
    // instance loader as a passive (non-removable) tag.
    if (st.loader !== "") list.push({ key: "loader", label: `加载器 · ${st.loader}`, onDelete: () => st.setLoader("") });
    else if (filters.loader) list.push({ key: "loader-auto", label: `随实例 · ${filters.loader}` });
    for (const category of st.categories)
      list.push({
        key: `cat-${category}`,
        label: MARKET_CATEGORIES.find((x) => x.value === category)?.label ?? category,
        onDelete: () => st.toggleCategory(category),
      });
    if (st.sort !== "relevance")
      list.push({
        key: "sort",
        label: `排序 · ${SORT_OPTIONS.find((o) => o.value === st.sort)?.label ?? st.sort}`,
        onDelete: () => st.setSort("relevance"),
      });
    return list;
  });

  return (
    <Show when={tags().length > 0}>
      <div class="market-active">
        <span class="market-active__label">当前筛选</span>
        <For each={tags()}>
          {(tag) => (
            <span class="market-active__tag">
              {tag.label}
              <Show when={tag.onDelete}>
                <button type="button" aria-label={`移除 ${tag.label}`} onClick={() => tag.onDelete?.()}>
                  <AppIcon name="close" size={11} />
                </button>
              </Show>
            </span>
          )}
        </For>
        <button type="button" class="market-active__clear" onClick={st.resetFilters}>清除全部</button>
      </div>
    </Show>
  );
}
