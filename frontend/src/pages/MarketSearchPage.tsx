import { Box } from "../ui";
import { Chip } from "../ui";
import { Stack } from "../ui";
import { TextField } from "../ui";
import { Typography } from "../ui";
import { Show, For, createEffect, createSignal, type JSX } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import type { MarketContentType } from "../api/types";
import { MarketItemCard } from "../components/MarketItemCard";
import {
  ActiveFilterChips,
  CategoryChips,
  LoaderChips,
  SortSelect,
} from "../components/MarketFilters";
import { PageHeader } from "../design-system/PageHeader";
import { StateView } from "../design-system/StateView";
import { useInstances, useMarketSearch } from "../hooks/queries";
import { marketStore } from "../stores/marketStore";

function loaderEnabled(type: MarketContentType | "all"): boolean {
  return type === "all" || type === "mod" || type === "modpack";
}

const TYPE_FILTERS: { value: MarketContentType | "all"; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "mod", label: "Mod" },
  { value: "modpack", label: "整合包" },
  { value: "resourcepack", label: "资源包" },
  { value: "shader", label: "光影" },
  { value: "world", label: "存档" },
];

function FilterLabel(props: { children: JSX.Element }) {
  return (
    <Typography variant="caption" sx={{ color: "text.secondary", flexShrink: 0 }}>
      {props.children}
    </Typography>
  );
}

function VersionChips() {
  const st = marketStore();
  const [text, setText] = createSignal("");
  const active = () => (st.clearVersion ? "all" : st.version ? "manual" : "auto");
  const submit = (value: string) => {
    const v = value.trim();
    if (v) {
      st.setVersion(v);
      st.setClearVersion(false);
    }
  };
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
      <FilterLabel>版本</FilterLabel>
      <Chip
        size="small"
        label="随实例"
        clickable
        color={active() === "auto" ? "primary" : "default"}
        onClick={() => {
          st.setClearVersion(false);
          st.setVersion("");
        }}
      />
      <Chip
        size="small"
        label="全部版本"
        clickable
        color={active() === "all" ? "primary" : "default"}
        onClick={() => {
          st.setClearVersion(true);
          st.setVersion("");
        }}
      />
      <TextField
        size="small"
        value={text()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => submit(text())}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            submit(text());
            (e.target as HTMLInputElement).blur();
          }
        }}
        placeholder={st.version || "输入版本号，如 1.20.1"}
        sx={{ width: 200 }}
        InputProps={{ sx: { "& input": { py: 0.4 } } }}
      />
      <Show when={active() === "manual" && st.version}>
        <Chip
          size="small"
          label={`手动 · ${st.version}`}
          color="info"
          onDelete={() => {
            st.setVersion("");
            st.setClearVersion(true);
          }}
        />
      </Show>
    </Box>
  );
}

export function MarketSearchPage() {
  const [sp, setSp] = useSearchParams<{ q?: string; type?: string }>();
  const q = () => (typeof sp.q === "string" ? sp.q : "") ?? "";
  const type = (): MarketContentType | undefined => {
    const t = typeof sp.type === "string" ? sp.type : undefined;
    return t === "mod" || t === "modpack" || t === "resourcepack" || t === "shader" || t === "world"
      ? t
      : undefined;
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
  const { data, isLoading, error, refetch } = useMarketSearch(() => ({
    q: q(),
    ...(activeType() !== "all" ? { type: activeType() as MarketContentType } : {}),
    loader: filters.loader,
    mcVersion: filters.mcVersion,
    categories: filters.categories,
    index: filters.sort,
    limit: 24,
  }));

  return (
    <Box component="section" sx={{ p: { xs: 2.5, md: 4 }, maxWidth: 1280, mx: "auto" }}>
      <PageHeader title="搜索结果" description={q() ? `“${q()}” 的搜索结果` : undefined} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input().trim()) setSp({ q: input().trim() });
        }}
        role="search"
      >
        <TextField
          fullWidth
          value={input()}
          onChange={(e) => setInput(e.target.value)}
          placeholder="继续搜索…"
          sx={{ mb: 2 }}
        />
      </form>

      <Stack direction="row" spacing={1} sx={{ mb: 2.5, flexWrap: "wrap", gap: 1 }}>
        <For each={TYPE_FILTERS}>
          {(f) => (
            <Chip
              label={f.label}
              clickable
              color={activeType() === f.value ? "primary" : "default"}
              onClick={() => {
                if (f.value === "all") setSp({ type: undefined });
                else setSp({ type: f.value });
              }}
            />
          )}
        </For>
      </Stack>

      <ActiveFilterChips type={activeType()} />

      <Box sx={{ display: "flex", flexDirection: "column", gap: 1, mb: 3 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <FilterLabel>加载器</FilterLabel>
          <Show
            when={loaderEnabled(activeType())}
            fallback={
              <Typography variant="caption" color="text.secondary">
                加载器仅适用于 Mod / 整合包
              </Typography>
            }
          >
            <LoaderChips />
          </Show>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <VersionChips />
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <FilterLabel>分类</FilterLabel>
          <CategoryChips />
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <FilterLabel>排序</FilterLabel>
          <SortSelect />
        </Box>
      </Box>

      <StateView
        loading={isLoading}
        error={error}
        onRetry={() => void refetch()}
        empty={data !== undefined && data.length === 0}
        emptyIcon="search_off"
        emptyTitle="没有找到相关项目"
        emptyDescription="换个关键词、类型或减少过滤条件再试试"
      >
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 1.5 }}>
          <For each={data ?? []}>{(item) => <MarketItemCard item={item} />}</For>
        </Box>
      </StateView>
    </Box>
  );
}
