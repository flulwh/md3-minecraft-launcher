import { For, Show, createEffect, createMemo, createSignal, on } from "solid-js";
import { settledData } from "./downloadListLayout";
import type { MarketContentType, MarketProviderId, MarketShaderLoader, MarketSortIndex } from "../api/types";
import { useInstances } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";
import { AppIcon } from "../design-system/AppIcon";
import { Badge, Button, ChipToggle, Select, TextInput } from "../fabrickit";

export interface EffectiveMarketFilters {
  instanceId: string | null;
  loader?: string;
  mcVersion?: string;
  categories: string[];
  sort: MarketSortIndex;
  shaderLoader?: MarketShaderLoader;
}

/** Loaders usable as Modrinth `categories` facets; '' = "auto (follow the instance)". */
const LOADER_CATEGORIES: { value: string; label: string }[] = [
  { value: "", label: "随实例" },
  { value: "fabric", label: "Fabric" },
  { value: "forge", label: "Forge" },
  { value: "quilt", label: "Quilt" },
  { value: "neoforge", label: "NeoForge" },
];

const loaderName = (value: string): string => LOADER_CATEGORIES.find((loader) => loader.value === value)?.label ?? value;

export type MarketCategory = { value: string; label: string };

/**
 * Modrinth categories are not shared across project types: `library` is a mod
 * category, `64x` only makes sense for resource packs and `ultra` only for
 * shaders. Keeping one table per type avoids offering facets that can only
 * return an empty result set.
 */
export const MARKET_CATEGORIES_BY_TYPE: Record<MarketContentType, MarketCategory[]> = {
  mod: [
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
  ],
  modpack: [
    { value: "adventure", label: "冒险" },
    { value: "combat", label: "战斗" },
    { value: "optimization", label: "性能优化" },
    { value: "technology", label: "科技" },
    { value: "magic", label: "魔法" },
    { value: "multiplayer", label: "多人" },
    { value: "quests", label: "任务" },
    { value: "kitchen-sink", label: "大型整合" },
    { value: "lightweight", label: "轻量" },
    { value: "challenging", label: "硬核" },
  ],
  resourcepack: [
    { value: "vanilla-like", label: "原版风" },
    { value: "realistic", label: "写实" },
    { value: "fantasy", label: "幻想" },
    { value: "decoration", label: "装饰" },
    { value: "16x", label: "16x" },
    { value: "32x", label: "32x" },
    { value: "64x", label: "64x" },
    { value: "128x", label: "128x" },
    { value: "audio", label: "声音" },
    { value: "fonts", label: "字体" },
  ],
  datapack: [
    { value: "adventure", label: "冒险" },
    { value: "utility", label: "实用" },
    { value: "worldgen", label: "世界生成" },
    { value: "technology", label: "科技" },
    { value: "magic", label: "魔法" },
    { value: "storage", label: "存储" },
    { value: "mobs", label: "生物" },
    { value: "decoration", label: "装饰" },
  ],
  world: [
    { value: "adventure", label: "冒险" },
    { value: "survival", label: "生存" },
    { value: "parkour", label: "跑酷" },
    { value: "puzzle", label: "解谜" },
    { value: "minigame", label: "小游戏" },
    { value: "horror", label: "恐怖" },
    { value: "building", label: "建筑" },
    { value: "skyblock", label: "空岛" },
  ],
  shader: [
    { value: "realistic", label: "写实" },
    { value: "semi-realistic", label: "半写实" },
    { value: "fantasy", label: "幻想" },
    { value: "vanilla-like", label: "原版风" },
    { value: "low", label: "低配" },
    { value: "medium", label: "中配" },
    { value: "high", label: "高配" },
    { value: "ultra", label: "顶配" },
    { value: "reflections", label: "反射" },
    { value: "colored-lighting", label: "彩色光照" },
  ],
};

/** Backwards-compatible mod category table (used by older call sites/tests). */
export const MARKET_CATEGORIES = MARKET_CATEGORIES_BY_TYPE.mod;

/** Categories valid for a resource type; `all` has no meaningful shared set. */
export function categoriesForType(type?: MarketContentType | "all"): MarketCategory[] {
  return type === "all" || type === undefined ? [] : MARKET_CATEGORIES_BY_TYPE[type];
}

const CATEGORY_LABELS = new Map<string, string>(
  Object.values(MARKET_CATEGORIES_BY_TYPE).flat().map((category) => [category.value, category.label]),
);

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
export function useMarketFilters(typeOrAccessor?: MarketContentType | "all" | (() => MarketContentType | "all" | undefined)): EffectiveMarketFilters {
  const type = () => (typeof typeOrAccessor === "function" ? typeOrAccessor() : typeOrAccessor);
  const st = marketStore();
  const instancesQuery = useInstances();

  const instance = () => settledData(instancesQuery)?.find((i) => i.id === st.instanceId);

  // Only mods/modpacks carry loader facets; applying a loader to a mixed
  // result set would silently hide resource packs and shaders.
  const loaderDriven = () => type() === "mod" || type() === "modpack";
  const autoLoader = () => {
    const inst = instance();
    return inst && inst.loader !== "vanilla" ? inst.loader : undefined;
  };
  const loader = (): string => (loaderDriven() ? (st.loader !== "" ? st.loader : autoLoader() ?? "") : "");

  const mcVersion = (): string | undefined => {
    if (st.clearVersion) return st.version || undefined;
    return st.version || instance()?.minecraftVersion || undefined;
  };
  const shaderLoader = (): MarketShaderLoader | undefined =>
    type() === "shader" && st.shaderLoader ? st.shaderLoader : undefined;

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
    get shaderLoader() {
      return shaderLoader();
    },
  };
}

/** "Browse for an instance" adapter: one place that explains what scopes the feed. */
export function MarketAdapterBar(props: { type?: MarketContentType | "all" }) {
  const st = marketStore();
  const instancesQuery = useInstances();
  const filters = useMarketFilters(() => props.type);
  const selected = () => settledData(instancesQuery)?.find((i) => i.id === st.instanceId);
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
            ...(settledData(instancesQuery) ?? []).map((i) => ({ value: i.id, label: i.name })),
          ]}
        />
      </div>
      <div class="market-adapter__context">
        <Show
          when={selected()}
          fallback={
            <span class="market-adapter__hint">
              {props.type === "mod" || props.type === "modpack"
                ? "选一个本地实例，内容会自动适配游戏版本与加载器。"
                : "选一个本地实例，内容会按游戏版本适配；这类资源不区分加载器。"}
            </span>
          }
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
          <ChipToggle active={st.loader === loader.value} disabled={props.disabled} onClick={() => st.setLoader(loader.value)}>
            {loader.label}
          </ChipToggle>
        )}
      </For>
    </div>
  );
}

/**
 * Version scope shared by the market home and search pages. "随实例" follows
 * the selected instance, "全部版本" removes the facet, and the input pins an
 * exact version such as 1.20.1 (PCL-style editable version box).
 */
export function VersionControls() {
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

/** Multi-select Modrinth `categories` facet, scoped to the active type. */
export function ShaderLoaderChips() {
  const st = marketStore();
  // CurseForge exposes one categoryId per search and treats the shader loader as
  // a category, so there it is either/or with the category chips.
  const choose = (value: "" | "iris" | "optifine"): void => {
    if (st.provider === "curseforge" && value !== "") st.setCategories([]);
    st.setShaderLoader(value);
  };
  return (
    <div class="market-chips" role="group" aria-label="光影加载器">
      <ChipToggle active={st.shaderLoader === ""} onClick={() => choose("")}>不限</ChipToggle>
      <ChipToggle active={st.shaderLoader === "iris"} onClick={() => choose("iris")}>Iris</ChipToggle>
      <ChipToggle active={st.shaderLoader === "optifine"} onClick={() => choose("optifine")}>OptiFine</ChipToggle>
    </div>
  );
}

const ALL_PROVIDERS: MarketProviderId[] = ["modrinth", "curseforge"];

export function MarketProviderChips(props: {
  providers: MarketProviderId[];
  value: MarketProviderId;
  onChange: (provider: MarketProviderId) => void;
  /** Restrict the visible sources when a content type only exists upstream. */
  allowed?: MarketProviderId[];
}) {
  const all = (): MarketProviderId[] => props.allowed ?? ALL_PROVIDERS;
  return (
    <div class="market-chips" role="group" aria-label="内容来源">
      <For each={all()}>
        {(provider) => {
          const available = () => props.providers.includes(provider);
          return (
            <ChipToggle
              active={props.value === provider}
              disabled={!available()}
              title={available()
                ? provider === "curseforge" ? "CurseForge 来源" : "Modrinth 来源"
                : provider === "curseforge" ? "需要在后端配置 CURSEFORGE_API_KEY" : "此内容类型仅支持 CurseForge"}
              onClick={() => { if (available()) props.onChange(provider); }}
            >
              {provider === "modrinth" ? "Modrinth" : "CurseForge"}
            </ChipToggle>
          );
        }}
      </For>
    </div>
  );
}

export function CategoryChips(props: { type?: MarketContentType | "all" }) {
  const st = marketStore();
  const categories = () => categoriesForType(props.type);
  return (
    <Show
      when={categories().length > 0}
      fallback={<span class="market-filter-row__hint">选择资源类型后可按分类筛选</span>}
    >
      <div class="market-chips" role="group" aria-label="分类筛选">
        <For each={categories()}>
          {(category) => (
            <ChipToggle
              active={st.categories.includes(category.value)}
              onClick={() => {
                if (st.provider === "curseforge") {
                  // CurseForge search accepts a single categoryId.
                  st.setShaderLoader("");
                  st.setCategories(st.categories.includes(category.value) ? [] : [category.value]);
                } else {
                  st.toggleCategory(category.value);
                }
              }}
            >
              {category.label}
            </ChipToggle>
          )}
        </For>
      </div>
    </Show>
  );
}

/**
 * Summarizes the active filter context as individually-removable tags, so the
 * user can see exactly what is scoping the results and drop one at a time.
 */
export function ActiveFilterChips(props: { type?: MarketContentType | "all" }) {
  const st = marketStore();
  const filters = useMarketFilters(() => props.type);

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
    // instance loader as a passive (non-removable) tag. Resource packs and shaders
    // have no loader facet, so never surface a stale tag there.
    const loaderDriven = props.type === "mod" || props.type === "modpack";
    if (loaderDriven && st.loader !== "") list.push({ key: "loader", label: `加载器 · ${loaderName(st.loader)}`, onDelete: () => st.setLoader("") });
    else if (loaderDriven && filters.loader) list.push({ key: "loader-auto", label: `随实例 · ${loaderName(filters.loader)}` });
    for (const category of st.categories)
      list.push({
        key: `cat-${category}`,
        label: CATEGORY_LABELS.get(category) ?? category,
        onDelete: () => st.toggleCategory(category),
      });
    if (props.type === "shader" && st.shaderLoader)
      list.push({
        key: "shader-loader",
        label: `${st.shaderLoader === "iris" ? "Iris" : "OptiFine"} 兼容`,
        onDelete: () => st.setShaderLoader(""),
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

/** Always mounted so the loading hint fades in and out without moving its row. */
export function MarketLoadingHint(props: { active: boolean }) {
  return (
    <span class="market-loading-hint" data-on={props.active || undefined} role="status" aria-hidden={props.active ? undefined : "true"}>
      <span class="market-loading-hint__spin" aria-hidden="true" />
      正在载入
    </span>
  );
}

/**
 * Brings the top of the results back into view after a page change. The
 * position is applied again once the next page renders, because the browser
 * may shift the scroll offset when placeholders are replaced.
 */
export function useResultsScroll(el: () => HTMLElement | undefined, settled: () => unknown): () => void {
  let pending = false;
  const align = (): void => {
    requestAnimationFrame(() => el()?.scrollIntoView?.({ block: "start", behavior: "instant" }));
  };
  createEffect(on(settled, (done) => {
    if (!done || !pending) return;
    pending = false;
    align();
  }, { defer: true }));
  return () => {
    const node = el();
    if (!node?.scrollIntoView || node.getBoundingClientRect().top >= 0) return;
    pending = true;
    align();
  };
}

/** Real server-side pagination controls driven by offset/total from the provider. */
export function MarketPager(props: {
  page: number;
  total: number;
  limit: number;
  loading?: boolean;
  onPage: (page: number) => void;
}) {
  const pages = () => Math.max(1, Math.ceil(props.total / props.limit));
  const from = () => (props.total === 0 ? 0 : (props.page - 1) * props.limit + 1);
  const to = () => Math.min(props.page * props.limit, props.total);
  return (
    <div class="market-pager" role="navigation" aria-label="结果分页">
      <span class="market-pager__summary">
        {props.total === 0 ? "0 项" : `${from()}–${to()} / 共 ${props.total} 项`}
        <span class="home-hero__dot" />
        第 {props.page} / {pages()} 页
      </span>
      <div class="market-pager__actions">
        <Button size="sm" variant="ghost" disabled={props.page <= 1 || props.loading} onClick={() => props.onPage(props.page - 1)}>
          上一页
        </Button>
        <Button size="sm" variant="soft" disabled={props.page >= pages() || props.loading} onClick={() => props.onPage(props.page + 1)}>
          下一页
        </Button>
      </div>
    </div>
  );
}
