import { For, Show, createMemo, createSignal } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import type { InstanceDto } from "../api/types";
import { CreateInstanceDialog } from "../components/CreateInstanceDialog";
import { ImportInstanceDialog } from "../components/ImportInstanceDialog";
import { InstanceCard } from "../components/InstanceCard";
import { InstanceCover } from "../components/InstanceCover";
import { AppIcon } from "../design-system/AppIcon";
import { LoaderChip } from "../design-system/LoaderChip";
import { useHistorySessions, useInstances, useUpdateInstance } from "../hooks/queries";
import { launchStore } from "../stores/launchStore";
import { loaderLabel } from "../lib/format";
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  Tip,
} from "../fabrickit";

type SortKey = "recent" | "name" | "version" | "created";
type ViewKey = "grid" | "list";

export function InstancesPage() {
  const instances = useInstances();
  const history = useHistorySessions(50);
  const navigate = useNavigate();
  const [query, setQuery] = createSignal("");
  const [view, setView] = createSignal<ViewKey>("grid");
  const [sort, setSort] = createSignal<SortKey>("recent");
  const [loaderFilter, setLoaderFilter] = createSignal<string>("all");
  const [tagFilter, setTagFilter] = createSignal<string>("");
  const [createOpen, setCreateOpen] = createSignal(false);
  const [importOpen, setImportOpen] = createSignal(false);

  const lastPlayedByInstance = createMemo(() => {
    const map = new Map<string, string>();
    for (const s of history.data?.sessions ?? []) {
      if (!map.has(s.instanceId)) map.set(s.instanceId, s.startedAt);
    }
    return map;
  });

  const allTags = createMemo(() => {
    const set = new Set<string>();
    for (const i of instances.data ?? []) for (const t of i.tags) set.add(t);
    return [...set].sort((a, b) => a.localeCompare(b, "zh-CN"));
  });

  const loaderOptions = createMemo(() => {
    const present = new Set((instances.data ?? []).map((i) => i.loader));
    return [
      { value: "all", label: "全部" },
      ...["vanilla", "fabric", "forge", "neoforge", "quilt"]
        .filter((loader) => present.has(loader))
        .map((loader) => ({ value: loader, label: loaderLabel(loader) })),
    ];
  });

  const filtered = createMemo(() => {
    let list = [...(instances.data ?? [])];
    const q = query().trim().toLowerCase();
    if (q) {
      list = list.filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.minecraftVersion.toLowerCase().includes(q) ||
          i.loader.toLowerCase().includes(q) ||
          i.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    const loader = loaderFilter();
    if (loader !== "all") list = list.filter((i) => i.loader === loader);
    const tag = tagFilter();
    if (tag !== "") list = list.filter((i) => i.tags.includes(tag));
    const lastPlayed = lastPlayedByInstance();
    switch (sort()) {
      case "name":
        list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, "zh-CN"));
        break;
      case "version":
        list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.minecraftVersion.localeCompare(a.minecraftVersion));
        break;
      case "created":
        list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt.localeCompare(a.createdAt));
        break;
      default: {
        list.sort((a, b) => {
          if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
          const ta = lastPlayed.get(a.id) ?? a.createdAt;
          const tb = lastPlayed.get(b.id) ?? b.createdAt;
          return tb.localeCompare(ta);
        });
      }
    }
    return list;
  });

  const total = () => instances.data?.length ?? 0;
  const runningPhases = launchStore((s) => s.byInstance);
  const runningCount = () => Object.values(runningPhases()).filter((s) => ["running", "launching", "stopping"].includes(s.phase)).length;
  const isFiltering = () => query().trim() !== "" || loaderFilter() !== "all" || tagFilter() !== "";
  const resetFilters = (): void => {
    setQuery("");
    setLoaderFilter("all");
    setTagFilter("");
  };

  return (
    <div class="fabric-page page">
      <PageHeader
        eyebrow="库"
        title="实例"
        description="每个实例都是一套独立的版本、加载器与存档。"
        meta={
          <span class="page-meta">
            <strong>{total()}</strong> 个实例
            <span class="home-hero__dot" />
            <strong>{instances.data?.filter((i) => i.favorite).length ?? 0}</strong> 个收藏
            <Show when={runningCount() > 0}>
              <span class="home-hero__dot" />
              <strong>{runningCount()}</strong> 个运行中
            </Show>
          </span>
        }
        actions={
          <>
            <Button variant="ghost" icon={<AppIcon name="upload_file" size={16} />} onClick={() => setImportOpen(true)}>
              导入
            </Button>
            <Button variant="primary" icon={<AppIcon name="add" size={16} />} onClick={() => setCreateOpen(true)}>
              新建实例
            </Button>
          </>
        }
      />

      <div class="page-toolbar">
        <SearchInput
          value={query()}
          onInput={setQuery}
          placeholder="搜索名称、版本或标签…"
          label="搜索实例"
          class="page-toolbar__search"
        />
        <div class="page-toolbar__loaders">
          <Segmented options={loaderOptions()} value={loaderFilter()} onChange={setLoaderFilter} ariaLabel="按加载器筛选" size="sm" />
        </div>
        <div class="page-toolbar__spacer" />
        <Select
          class="page-toolbar__select"
          size="sm"
          value={tagFilter()}
          onChange={setTagFilter}
          ariaLabel="按标签筛选"
          options={[{ value: "", label: "全部标签" }, ...allTags().map((t) => ({ value: t, label: `#${t}` }))]}
        />
        <Select
          class="page-toolbar__select page-toolbar__select--sort"
          size="sm"
          value={sort()}
          onChange={setSort}
          ariaLabel="排序方式"
          options={[
            { value: "recent", label: "最近游玩" },
            { value: "name", label: "名称" },
            { value: "version", label: "版本" },
            { value: "created", label: "创建时间" },
          ]}
        />
        <div class="view-toggle" role="group" aria-label="视图切换">
          <Tip label="网格视图">
            <IconButton label="网格视图" size="sm" aria-pressed={view() === "grid"} class={view() === "grid" ? "is-active" : undefined} onClick={() => setView("grid")}>
              <AppIcon name="grid_view" size={16} />
            </IconButton>
          </Tip>
          <Tip label="列表视图">
            <IconButton label="列表视图" size="sm" aria-pressed={view() === "list"} class={view() === "list" ? "is-active" : undefined} onClick={() => setView("list")}>
              <AppIcon name="view_list" size={16} />
            </IconButton>
          </Tip>
        </div>
      </div>

      <Show when={instances.isLoading}>
        <div class="instance-grid" aria-busy="true" aria-label="正在载入实例">
          <For each={[0, 1, 2, 3, 4, 5]}>
            {() => (
              <div class="fk-card instance-skeleton">
                <div class="instance-card__head">
                  <Skeleton width={62} height={62} radius={18} />
                  <div class="instance-card__loading-lines">
                    <Skeleton width="55%" height={14} />
                    <Skeleton width="35%" height={10} />
                  </div>
                </div>
                <Skeleton width="70%" height={20} radius={999} />
                <Skeleton width="100%" height={34} radius={10} />
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={instances.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void instances.refetch()} title="无法载入实例列表" />}
      </Show>

      <Show when={!instances.isLoading && !instances.error && total() === 0}>
        <EmptyState
          icon={<AppIcon name="widgets" size={26} />}
          title="还没有实例"
          description="创建你的第一个 Minecraft 实例：选择版本与加载器即可开始。"
          action={
            <Button variant="primary" icon={<AppIcon name="add" size={16} />} onClick={() => setCreateOpen(true)}>
              创建实例
            </Button>
          }
        />
      </Show>

      <Show when={!instances.isLoading && total() > 0 && filtered().length === 0}>
        <EmptyState
          compact
          icon={<AppIcon name="search_off" size={24} />}
          title="没有符合筛选的实例"
          description={isFiltering() ? "试试换个关键词，或清除筛选条件。" : undefined}
          action={
            <Show when={isFiltering()}>
              <Button variant="soft" size="sm" onClick={resetFilters}>清除筛选</Button>
            </Show>
          }
        />
      </Show>

      <Show when={filtered().length > 0}>
        <Show
          when={view() === "grid"}
          fallback={
            <div class="fk-card instance-list">
              <For each={filtered()}>
                {(inst) => <InstanceRow instance={inst} lastPlayedAt={lastPlayedByInstance().get(inst.id) ?? null} />}
              </For>
            </div>
          }
        >
          <div class="instance-grid">
            <For each={filtered()}>
              {(inst) => <InstanceCard instance={inst} lastPlayedAt={lastPlayedByInstance().get(inst.id) ?? null} />}
            </For>
          </div>
        </Show>
      </Show>

      <CreateInstanceDialog open={createOpen()} onClose={() => setCreateOpen(false)} onCreated={() => navigate("/downloads")} />
      <ImportInstanceDialog open={importOpen()} onClose={() => setImportOpen(false)} />
    </div>
  );
}

function InstanceRow(props: { instance: InstanceDto; lastPlayedAt: string | null }) {
  const updateInstance = useUpdateInstance(() => props.instance.id);
  return (
    <div class="instance-row">
      <A class="instance-row__link" href={`/instances/${props.instance.id}`} aria-label={`打开实例 ${props.instance.name}`} />
      <InstanceCover name={props.instance.name} size="sm" />
      <div class="instance-row__identity">
        <span class="instance-row__name">{props.instance.name}</span>
        <span class="instance-row__meta">Minecraft {props.instance.minecraftVersion}</span>
      </div>
      <div class="instance-row__tags">
        <For each={props.instance.tags.slice(0, 2)}>
          {(tag) => <span class="instance-row__tag">#{tag}</span>}
        </For>
        <Show when={props.instance.tags.length > 2}>
          <span class="instance-row__tag">+{props.instance.tags.length - 2}</span>
        </Show>
      </div>
      <LoaderChip loader={props.instance.loader} version={null} />
      <span class="instance-row__memory">{props.instance.memoryMaxMb} MB</span>
      <div class="instance-row__tools">
        <IconButton
          label={props.instance.favorite ? "取消收藏" : "收藏"}
          size="sm"
          class={props.instance.favorite ? "is-favorite" : undefined}
          onClick={(event) => {
            event.stopPropagation();
            updateInstance.mutate({ favorite: !props.instance.favorite });
          }}
        >
          <AppIcon name="star" size={16} filled={props.instance.favorite} />
        </IconButton>
        <AppIcon name="chevron_right" size={16} />
      </div>
    </div>
  );
}
