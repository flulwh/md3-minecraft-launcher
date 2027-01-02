import { NAV_NAMES } from "../lib/navNames";
import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { usePageSearchParams } from "../layout/KeepAlivePages";
import { useQueryClient } from "@tanstack/solid-query";
import type { InstanceDto, InstancePatchInput } from "../api/types";
import { instancesApi } from "../api/instancesApi";
import { CreateInstanceDialog } from "../components/CreateInstanceDialog";
import { ImportInstanceDialog } from "../components/ImportInstanceDialog";
import { InstanceActions } from "../components/InstanceActions";
import { InstanceCard } from "../components/InstanceCard";
import { FadeShow, InstanceCover } from "../components/InstanceCover";
import { AppIcon } from "../design-system/AppIcon";
import { useHistorySessions, useInstances, useUpdateInstance } from "../hooks/queries";
import { startLaunch, stopSession } from "../lib/actions";
import { launchStore } from "../stores/launchStore";
import { fmtBytes, fmtRelative, loaderLabel } from "../lib/format";
import { copyText } from "../lib/toolkit";
import { workspaceStore } from "../stores/workspaceStore";
import { toast } from "../stores/toastStore";
import {
  Button,
  Checkbox,
  ChipToggle,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  TextInput,
  Tip,
} from "../fabrickit";
import { OfficialMore } from "../features/OfficialGroup";
import { InstanceHealthPanel } from "../features/OfficialPanels";

type SortKey = "recent" | "name" | "version" | "created";
type ViewKey = "grid" | "list";
type ScopeKey = "all" | "favorite" | "running";

export function InstancesPage() {
  const instances = useInstances();
  const history = useHistorySessions(50);
  const navigate = useNavigate();
  const [query, setQuery] = createSignal("");
  const [view, setView] = createSignal<ViewKey>("grid");
  const [sort, setSort] = createSignal<SortKey>("recent");
  const [loaderFilter, setLoaderFilter] = createSignal<string>("all");
  const [scopeFilter, setScopeFilter] = createSignal<ScopeKey>("all");
  const [tagFilter, setTagFilter] = createSignal<string>("");
  const [createOpen, setCreateOpen] = createSignal(false);
  const [importOpen, setImportOpen] = createSignal(false);
  const [searchParams, setSearchParams] = usePageSearchParams<{ collection?: string; new?: string; import?: string }>();
  const collections = workspaceStore((state) => state.collections);
  const [selectMode, setSelectMode] = createSignal(false);
  const [selectedIds, setSelectedIds] = createSignal<string[]>([]);
  const [bulkCollectionOpen, setBulkCollectionOpen] = createSignal(false);
  const [bulkTagOpen, setBulkTagOpen] = createSignal(false);
  const [bulkTag, setBulkTag] = createSignal("");
  const [targetCollection, setTargetCollection] = createSignal("");
  const [compareOpen, setCompareOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const qc = useQueryClient();
  const collectionId = () => searchParams.collection ?? "";

  createEffect(() => {
    if (searchParams.new !== "1") return;
    setCreateOpen(true);
    setSearchParams({ collection: searchParams.collection, new: undefined, import: undefined }, { replace: true });
  });

  createEffect(() => {
    if (searchParams.import !== "1") return;
    setImportOpen(true);
    setSearchParams({ collection: searchParams.collection, new: undefined, import: undefined }, { replace: true });
  });

  createEffect(() => {
    if (!collectionId()) return;
    if (!collections().some((collection) => collection.id === collectionId())) {
      setSearchParams({ collection: undefined }, { replace: true });
    }
  });

  const runningPhases = launchStore((s) => s.byInstance);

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
      ...["vanilla", "fabric", "forge", "neoforge", "quilt", "liteloader"]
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
    const scope = scopeFilter();
    if (scope === "favorite") list = list.filter((i) => i.favorite);
    if (scope === "running") {
      const phases = runningPhases();
      list = list.filter((i) => ["running", "launching", "stopping"].includes(phases[i.id]?.phase ?? "idle"));
    }
    const tag = tagFilter();
    if (tag !== "") list = list.filter((i) => i.tags.includes(tag));
    const activeCollection = collections().find((collection) => collection.id === collectionId());
    if (activeCollection) list = list.filter((i) => activeCollection.instanceIds.includes(i.id));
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
  const runningCount = () => Object.values(runningPhases()).filter((s) => ["running", "launching", "stopping"].includes(s.phase)).length;
  const isFiltering = () => query().trim() !== "" || loaderFilter() !== "all" || scopeFilter() !== "all" || tagFilter() !== "" || Boolean(collectionId());
  const resetFilters = (): void => {
    setQuery("");
    setLoaderFilter("all");
    setScopeFilter("all");
    setTagFilter("");
    if (collectionId()) setSearchParams({ collection: undefined }, { replace: true });
  };

  const selectedInstances = createMemo(() =>
    (instances.data ?? []).filter((instance) => selectedIds().includes(instance.id)),
  );
  const toggleSelected = (id: string): void => {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  };
  const exitSelect = (): void => {
    setSelectMode(false);
    setSelectedIds([]);
  };
  const patchMany = async (patch: InstancePatchInput, label: string): Promise<void> => {
    const ids = selectedIds();
    if (ids.length === 0) return;
    setBusy(true);
    try {
      await Promise.all(ids.map((id) => instancesApi.update(id, patch)));
      await qc.invalidateQueries({ queryKey: ["instances"] });
      toast.success(`${label}：${ids.length} 个实例`);
      exitSelect();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `${label}失败`);
    } finally {
      setBusy(false);
    }
  };
  const bulkTagAdd = async (): Promise<void> => {
    const tag = bulkTag().trim().replace(/^#/, "");
    if (!tag) return;
    const ids = new Set(selectedIds());
    setBusy(true);
    try {
      await Promise.all(
        selectedInstances().map((instance) =>
          instancesApi.update(instance.id, { tags: [...new Set([...instance.tags, tag])] }),
        ),
      );
      await qc.invalidateQueries({ queryKey: ["instances"] });
      toast.success(`已为 ${ids.size} 个实例添加 #${tag}`);
      setBulkTag("");
      setBulkTagOpen(false);
      exitSelect();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "添加标签失败");
    } finally {
      setBusy(false);
    }
  };
  const addToCollection = (): void => {
    const collection = collections().find((item) => item.id === targetCollection());
    if (!collection) return;
    workspaceStore.getState().addInstancesToCollection(collection.id, selectedIds());
    toast.success(`已加入集合「${collection.name}」`);
    setBulkCollectionOpen(false);
    setTargetCollection("");
    exitSelect();
  };
  const copyBulkSummary = (): void => {
    const text = selectedInstances()
      .map((instance) => `${instance.name} · Minecraft ${instance.minecraftVersion} · ${loaderLabel(instance.loader)} · ${instance.memoryMaxMb} MB`)
      .join("\n");
    void copyText(text).then((ok) => ok ? toast.success("实例摘要已复制") : toast.error("复制失败"));
  };

  return (
    <div class="fabric-page page page--instances">
      <PageHeader
        title={NAV_NAMES.instances}
        description="每个实例都是一套独立的版本、加载器与存档。"
        meta={
          <span class="page-meta">
            <span><strong>{total()}</strong> 个实例</span>
            <span class="home-hero__dot" />
            <span><strong>{instances.data?.filter((i) => i.favorite).length ?? 0}</strong> 个收藏</span>
            <Show when={runningCount() > 0}>
              <span class="home-hero__dot" />
              <span><strong>{runningCount()}</strong> 个运行中</span>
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

      <InstanceHealthPanel />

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
        <div class="page-toolbar__scope" role="group" aria-label="按状态筛选">
          <ChipToggle active={scopeFilter() === "all"} onClick={() => setScopeFilter("all")}>全部状态</ChipToggle>
          <ChipToggle active={scopeFilter() === "favorite"} onClick={() => setScopeFilter("favorite")}>收藏</ChipToggle>
          <ChipToggle active={scopeFilter() === "running"} onClick={() => setScopeFilter("running")}>运行中</ChipToggle>
        </div>
        <div class="page-toolbar__spacer" />
        <div class="instance-toolbar__end">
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
        <Tip label={selectMode() ? "退出批量选择" : "批量选择实例"}>
          <IconButton
            label={selectMode() ? "退出批量选择" : "批量选择实例"}
            size="sm"
            aria-pressed={selectMode()}
            class={selectMode() ? "is-active" : undefined}
            onClick={() => selectMode() ? exitSelect() : setSelectMode(true)}
          >
            <AppIcon name="list_alt" size={16} />
          </IconButton>
        </Tip>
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
      </div>

      <Show when={collections().length > 0}>
        <div class="instance-collections" role="group" aria-label="按集合筛选">
          <span class="instance-collections__label"><AppIcon name="collections" size={14} />集合</span>
          <ChipToggle active={!collectionId()} onClick={() => setSearchParams({ collection: undefined }, { replace: true })}>全部</ChipToggle>
          <For each={collections()}>
            {(collection) => (
              <ChipToggle
                active={collectionId() === collection.id}
                onClick={() => setSearchParams({ collection: collection.id }, { replace: true })}
                title={collection.description || collection.name}
              >
                <span class="instance-collection-dot" data-color={collection.color} />{collection.name}
                <span class="instance-collection-count">{collection.instanceIds.length}</span>
              </ChipToggle>
            )}
          </For>
          <A class="instance-collections__manage" href="/studio?tab=collections"><AppIcon name="tune" size={13} />管理集合</A>
        </div>
      </Show>

      <FadeShow when={selectMode()}>
        <div class="instance-bulkbar" role="toolbar" aria-label="批量操作">
          <div class="instance-bulkbar__count">
            <strong>{selectedIds().length}</strong>
            <span>已选择</span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSelectedIds(selectedIds().length === filtered().length ? [] : filtered().map((instance) => instance.id))}
          >
            {selectedIds().length === filtered().length ? "取消全选" : "全选当前"}
          </Button>
          <span class="instance-bulkbar__spacer" />
          <Button size="sm" variant="soft" disabled={!selectedIds().length || busy()} onClick={() => void patchMany({ favorite: true }, "已收藏")}>收藏</Button>
          <Button size="sm" variant="ghost" disabled={!selectedIds().length || busy()} onClick={() => void patchMany({ favorite: false }, "已取消收藏")}>取消收藏</Button>
          <Button size="sm" variant="ghost" disabled={!selectedIds().length} onClick={() => setBulkTagOpen(true)}>加标签</Button>
          <Button size="sm" variant="ghost" disabled={!selectedIds().length || collections().length === 0} onClick={() => { setTargetCollection(collections()[0]?.id ?? ""); setBulkCollectionOpen(true); }}>加入集合</Button>
          <Button size="sm" variant="ghost" disabled={!selectedIds().length} onClick={copyBulkSummary}>复制摘要</Button>
          <Button size="sm" variant="primary" disabled={selectedIds().length < 2 || selectedIds().length > 4} onClick={() => setCompareOpen(true)}>比较</Button>
          <IconButton label="退出批量选择" size="sm" onClick={exitSelect}><AppIcon name="close" size={15} /></IconButton>
        </div>
      </FadeShow>

      <Show when={instances.isLoading}>
        <div class="instance-grid" aria-busy="true" aria-label="正在载入实例">
          <For each={[0, 1, 2, 3, 4, 5]}>
            {() => (
              <div class="fk-card instance-skeleton">
                <div class="instance-card__head">
                  <Skeleton width={40} height={40} radius={6} />
                  <div class="instance-card__loading-lines">
                    <Skeleton width="55%" height={12} radius={4} />
                    <Skeleton width="38%" height={10} radius={4} />
                  </div>
                </div>
                <Skeleton width={96} height={22} radius={6} />
                <div class="instance-card__foot">
                  <Skeleton width="45%" height={10} radius={4} />
                  <Skeleton width={60} height={24} radius={6} />
                </div>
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
                {(inst) => (
                  <InstanceRow
                    instance={inst}
                    lastPlayedAt={lastPlayedByInstance().get(inst.id) ?? null}
                    selectMode={selectMode()}
                    selected={selectedIds().includes(inst.id)}
                    onToggle={() => toggleSelected(inst.id)}
                  />
                )}
              </For>
            </div>
          }
        >
          <div class="instance-grid">
            <For each={filtered()}>
              {(inst) => (
                <div class="instance-select-wrap" data-selected={selectedIds().includes(inst.id) || undefined} data-selecting={selectMode() || undefined}>
                  <Show when={selectMode()}>
                    <Checkbox
                      class="instance-select-box"
                      checked={selectedIds().includes(inst.id)}
                      onChange={() => toggleSelected(inst.id)}
                      label={<span class="sr-only">选择 {inst.name}</span>}
                    />
                  </Show>
                  <InstanceCard
                    instance={inst}
                    lastPlayedAt={lastPlayedByInstance().get(inst.id) ?? null}
                    onClick={selectMode() ? () => toggleSelected(inst.id) : undefined}
                  />
                </div>
              )}
            </For>
          </div>
        </Show>
      </Show>

      <OfficialMore page="instances" label="实例工具" />

      <CreateInstanceDialog open={createOpen()} onClose={() => setCreateOpen(false)} onCreated={() => navigate("/downloads")} />
      <ImportInstanceDialog open={importOpen()} onClose={() => setImportOpen(false)} />

      <Dialog
        open={bulkTagOpen()}
        onClose={() => setBulkTagOpen(false)}
        title={`给 ${selectedIds().length} 个实例添加标签`}
        description="标签会追加到每个实例现有标签之后，重复标签自动去重。"
        icon={<AppIcon name="label" size={20} />}
        size="sm"
        actions={
          <>
            <Button variant="ghost" onClick={() => setBulkTagOpen(false)}>取消</Button>
            <Button variant="primary" loading={busy()} disabled={!bulkTag().trim()} onClick={() => void bulkTagAdd()}>添加</Button>
          </>
        }
      >
        <TextInput
          value={bulkTag()}
          onInput={(event) => setBulkTag(event.currentTarget.value)}
          label="标签"
          placeholder="例如：联机"
          maxlength={20}
          autofocus
        />
      </Dialog>

      <Dialog
        open={bulkCollectionOpen()}
        onClose={() => setBulkCollectionOpen(false)}
        title="加入集合"
        description="选择目标集合；已在集合中的实例会自动跳过。"
        icon={<AppIcon name="collections" size={20} />}
        size="sm"
        actions={
          <>
            <Button variant="ghost" onClick={() => setBulkCollectionOpen(false)}>取消</Button>
            <Button variant="primary" onClick={addToCollection} disabled={!targetCollection()}>加入</Button>
          </>
        }
      >
        <Select
          value={targetCollection()}
          onChange={setTargetCollection}
          ariaLabel="目标集合"
          label="集合"
          options={collections().map((collection) => ({ value: collection.id, label: `${collection.name}（${collection.instanceIds.length}）` }))}
        />
      </Dialog>

      <Dialog
        open={compareOpen()}
        onClose={() => setCompareOpen(false)}
        title="比较实例"
        description="比较版本、加载器、内存与标签，快速找出差异。"
        icon={<AppIcon name="swap_horiz" size={20} />}
        size="lg"
        actions={<Button variant="primary" onClick={() => setCompareOpen(false)}>关闭</Button>}
      >
        <div class="instance-compare" style={{ "--compare-count": selectedInstances().length }}>
          <div class="instance-compare__row instance-compare__row--head">
            <span />
            <For each={selectedInstances()}>{(instance) => <strong>{instance.name}</strong>}</For>
          </div>
          <For each={[
            { label: "Minecraft", value: (instance: InstanceDto) => instance.minecraftVersion },
            { label: "加载器", value: (instance: InstanceDto) => `${loaderLabel(instance.loader)}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ""}` },
            { label: "最大内存", value: (instance: InstanceDto) => `${instance.memoryMaxMb} MB` },
            { label: "状态", value: (instance: InstanceDto) => instance.status === "READY" ? "已就绪" : instance.status },
            { label: "标签", value: (instance: InstanceDto) => instance.tags.length ? instance.tags.map((tag) => `#${tag}`).join(" ") : "—" },
            { label: "Java", value: (instance: InstanceDto) => instance.javaPath ?? "自动" },
            { label: "创建时间", value: (instance: InstanceDto) => new Date(instance.createdAt).toLocaleDateString("zh-CN") },
          ]}>
            {(row) => (
              <div class="instance-compare__row">
                <span>{row.label}</span>
                <For each={selectedInstances()}>{(instance) => <span>{row.value(instance)}</span>}</For>
              </div>
            )}
          </For>
        </div>
      </Dialog>
    </div>
  );
}

function InstanceRow(props: {
  instance: InstanceDto;
  lastPlayedAt: string | null;
  selectMode?: boolean;
  selected?: boolean;
  onToggle?: () => void;
}) {
  const navigate = useNavigate();
  const updateInstance = useUpdateInstance(() => props.instance.id);
  const phase = launchStore((s) => s.byInstance[props.instance.id]?.phase ?? "idle");
  const runningLike = () => ["running", "launching"].includes(phase());
  return (
    <div
      class="instance-row"
      data-selected={props.selected || undefined}
      data-selecting={props.selectMode || undefined}
      data-running={runningLike() || undefined}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest("button, a, input, textarea, select, [role='menu']")) return;
        if (props.selectMode) {
          props.onToggle?.();
          return;
        }
        navigate(`/instances/${props.instance.id}`);
      }}
    >
      <A
        class="instance-row__link"
        href={`/instances/${props.instance.id}`}
        aria-label={`打开实例 ${props.instance.name}`}
        onClick={(event) => {
          if (!props.selectMode) return;
          event.preventDefault();
          props.onToggle?.();
        }}
      />
      <Show when={props.selectMode}>
        <Checkbox
          class="instance-row__check"
          checked={Boolean(props.selected)}
          onChange={() => props.onToggle?.()}
          label={<span class="sr-only">选择 {props.instance.name}</span>}
        />
      </Show>
      <InstanceCover name={props.instance.name} iconPath={props.instance.iconPath} size="sm" />
      <div class="instance-row__identity">
        <span class="instance-row__name">{props.instance.name}</span>
        <span class="instance-row__meta">Minecraft {props.instance.minecraftVersion} · {loaderLabel(props.instance.loader)} · {fmtRelative(props.lastPlayedAt)}</span>
      </div>
      <div class="instance-row__tags">
        <For each={props.instance.tags.slice(0, 2)}>
          {(tag) => <span class="instance-row__tag">#{tag}</span>}
        </For>
        <Show when={props.instance.tags.length > 2}>
          <span class="instance-row__tag">+{props.instance.tags.length - 2}</span>
        </Show>
      </div>
      <span class="instance-row__memory">{fmtBytes((props.instance.memoryMaxMb ?? 0) * 1024 * 1024)}</span>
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
        <Show
          when={runningLike() || phase() === "stopping"}
          fallback={
            <Button size="sm" variant="primary" onClick={(event) => { event.stopPropagation(); void startLaunch(props.instance.id); }}>
              启动
            </Button>
          }
        >
          <Button size="sm" variant="danger" onClick={(event) => { event.stopPropagation(); void stopSession(props.instance.id); }}>
            停止
          </Button>
        </Show>
        <InstanceActions instance={props.instance} />
      </div>
    </div>
  );
}
