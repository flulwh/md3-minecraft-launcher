import { Box } from "../ui";
import { Chip } from "../ui";
import { FormControl } from "../ui";
import { MenuItem } from "../ui";
import { Select } from "../ui";
import { Typography } from "../ui";
import { createMemo, For, Show } from "solid-js";
import type { MarketContentType, MarketSortIndex } from "../api/types";
import { useInstances } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";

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
 * carry a loader; resource/shader/world packs do not).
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

export function MarketAdapterBar() {
  const st = marketStore();
  const instancesQuery = useInstances();
  const filters = useMarketFilters();

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        flexWrap: "wrap",
        mb: 2,
        p: 1.5,
        borderRadius: 2,
        border: "1px solid",
        borderColor: "outlineVariant",
        bgcolor: "surfaceContainerLow",
      }}
    >
      <FormControl size="small" sx={{ minWidth: 180 }}>
        <Select
          displayEmpty
          value={st.instanceId ?? ""}
          onChange={(e) => st.setInstance(e.target.value ? (e.target.value as string) : null)}
          renderValue={(v: string) => {
            if (!v) return <Typography color="text.secondary" sx={{ fontSize: 14 }}>选择适配的实例</Typography>;
            return instancesQuery.data?.find((i) => i.id === v)?.name ?? "已选实例";
          }}
          aria-label="选择适配实例"
        >
          <MenuItem value="">
            <em>不对接实例（浏览全部）</em>
          </MenuItem>
          <For each={instancesQuery.data ?? []}>
            {(i) => (
              <MenuItem value={i.id}>
                {i.name}
              </MenuItem>
            )}
          </For>
        </Select>
      </FormControl>

      <Show
        when={st.instanceId}
        fallback={
          <Typography variant="caption" color="text.secondary">
            选择本地实例后，市场内容将自动适配其游戏版本与加载器
          </Typography>
        }
      >
        <Show when={filters.loader}>
          <Chip size="small" color="primary" label={`加载器 · ${filters.loader}`} />
        </Show>
        <Show when={filters.mcVersion}>
          <Chip size="small" color="primary" label={`版本 · ${filters.mcVersion}`} />
        </Show>
        <Box sx={{ flex: 1 }} />
        <Chip size="small" label="重置过滤" variant="outlined" onClick={st.resetFilters} clickable />
      </Show>
    </Box>
  );
}

export function SortSelect() {
  const st = marketStore();
  return (
    <FormControl size="small" sx={{ minWidth: 120 }}>
      <Select
        value={st.sort}
        onChange={(e) => st.setSort(e.target.value as MarketSortIndex)}
        aria-label="排序方式"
        renderValue={(v: MarketSortIndex) => SORT_OPTIONS.find((o) => o.value === v)?.label ?? v}
      >
        <For each={SORT_OPTIONS}>
          {(o) => (
            <MenuItem value={o.value}>
              {o.label}
            </MenuItem>
          )}
        </For>
      </Select>
    </FormControl>
  );
}

export function LoaderChips(props: { disabled?: boolean }) {
  const st = marketStore();
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <For each={LOADER_CATEGORIES}>
        {(l) => (
          <Chip
            size="small"
            label={l === "" ? "随实例" : l}
            clickable
            disabled={props.disabled}
            color={st.loader === l ? "primary" : "default"}
            onClick={() => st.setLoader(l)}
          />
        )}
      </For>
    </Box>
  );
}

/** Multi-select Modrinth `categories` facet, each chip togglable. */
export function CategoryChips() {
  const st = marketStore();
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
      <For each={MARKET_CATEGORIES}>
        {(c) => {
          const active = () => st.categories.includes(c.value);
          return (
            <Chip
              size="small"
              clickable
              label={c.label}
              color={active() ? "primary" : "default"}
              variant={active() ? "filled" : "outlined"}
              onDelete={active() ? () => st.toggleCategory(c.value) : undefined}
              onClick={() => st.toggleCategory(c.value)}
            />
          );
        }}
      </For>
    </Box>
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
    for (const c of st.categories)
      list.push({
        key: `cat-${c}`,
        label: MARKET_CATEGORIES.find((x) => x.value === c)?.label ?? c,
        onDelete: () => st.toggleCategory(c),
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
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.75,
          flexWrap: "wrap",
          mb: 2,
          p: 1,
          borderRadius: 1.5,
          border: "1px dashed",
          borderColor: "outlineVariant",
        }}
      >
        <Typography variant="caption" sx={{ color: "text.secondary", mr: 0.5 }}>
          当前筛选
        </Typography>
        <For each={tags()}>
          {(t) => (
            <Chip
              size="small"
              color="info"
              variant={t.onDelete ? "filled" : "outlined"}
              label={t.label}
              onDelete={t.onDelete}
            />
          )}
        </For>
        <Box sx={{ flex: 1 }} />
        <Chip size="small" variant="outlined" color="error" label="清除全部" onClick={st.resetFilters} />
      </Box>
    </Show>
  );
}
