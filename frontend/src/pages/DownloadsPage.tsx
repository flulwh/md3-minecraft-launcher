import { NAV_NAMES } from "../lib/navNames";
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { animateSurface } from "../fluid/compositor";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { DownloadTaskRow, type DownloadControlAction } from "../components/DownloadTaskRow";
import {
  computeScrollAnchorDelta,
  computeVirtualRange,
  createRowLayout,
  settledData,
  type HeightUpdate,
  type RowLayout,
} from "../components/downloadListLayout";
import { installStore } from "../stores/installStore";
import { downloadsApi } from "../api/launcherApi";
import { copyText, downloadText } from "../lib/toolkit";
import { toast } from "../stores/toastStore";
import { useDownloadControl, useDownloads, useInstances } from "../hooks/queries";
import { fmtBytes, fmtSpeed } from "../lib/format";
import { INSTALL_LIVE_PHASES, INSTALL_PHASE_LABEL, installPhaseColor } from "../lib/installPhase";
import type { InstallationSnapshot, InstanceDto } from "../api/types";
import {
  Badge,
  Button,
  Confirm,
  EmptyState,
  ErrorState,
  PageHeader,
  ProgressBar,
  SearchInput,
  Segmented,
  Skeleton,
  Tip,
} from "../fabrickit";
import { OfficialMore } from "../features/OfficialGroup";
import { DownloadTrendPanel } from "../features/OfficialPanels";

type StatusFilter = "all" | "downloading" | "paused" | "completed" | "failed" | "cancelled";

const FILTERS: Array<{ key: StatusFilter; label: string; hint: string }> = [
  { key: "all", label: "全部", hint: "包含进行中与历史任务" },
  { key: "downloading", label: "进行中", hint: "仅显示正在下载或排队的任务" },
  { key: "paused", label: "已暂停", hint: "仅显示已暂停的任务" },
  { key: "completed", label: "已完成", hint: "仅显示已完成的历史任务" },
  { key: "failed", label: "失败", hint: "仅显示失败的历史任务" },
  { key: "cancelled", label: "已取消", hint: "仅显示已取消的历史任务" },
];

const FILTER_OPTIONS = FILTERS.map((f) => ({ value: f.key, label: f.label }));

// Only the rows intersecting the scroll viewport (plus a small overscan) exist
// in the DOM. A large asset install can produce thousands of tasks, and
// mounting all of them at once stalls rendering and makes scrolling janky.
// Rows are auto-sized (wrapping filenames, narrow windows), so the layout is
// driven by measured heights rather than a fixed row height.
const OVERSCAN_ROWS = 6;
const FALLBACK_VIEWPORT_HEIGHT = 600;

export function DownloadsPage() {
  const downloads = useDownloads();
  const instances = useInstances();
  const navigate = useNavigate();
  const installs = installStore((s) => s.active);
  const control = useDownloadControl();
  const [query, setQuery] = createSignal("");
  // Default to every task so finished history is visible on first open; the
  // compact status filters remain one click away for narrowing the list.
  const [statusFilter, setStatusFilter] = createSignal<StatusFilter>("all");
  const [confirmCancelAll, setConfirmCancelAll] = createSignal(false);
  const [bulkBusy, setBulkBusy] = createSignal(false);
  let listRef: HTMLDivElement | undefined;
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportHeight, setViewportHeight] = createSignal(FALLBACK_VIEWPORT_HEIGHT);

  // Measured row heights keyed by task id. A plain Map avoids copying the whole
  // cache on every resize; layoutVersion() notifies the layout memo instead.
  const measuredHeights = new Map<string, number>();
  const pendingHeightChanges = new Set<string>();
  const [layoutVersion, setLayoutVersion] = createSignal(0);
  const recordHeight = (taskId: string, height: number): void => {
    if (!Number.isFinite(height) || height <= 0) return;
    const previous = measuredHeights.get(taskId);
    if (previous !== undefined && Math.abs(previous - height) < 0.5) return;
    measuredHeights.set(taskId, height);
    pendingHeightChanges.add(taskId);
    setLayoutVersion((version) => version + 1);
  };

  const onControl = (taskId: string, action: DownloadControlAction): void => {
    control.mutate({ taskId, action });
  };

  const data = () => settledData(downloads);
  const tasksWithStatus = (statuses: string[]) => (data()?.tasks ?? []).filter((task) => statuses.includes(task.status));
  const bulkControl = async (action: DownloadControlAction, statuses: string[], label: string): Promise<void> => {
    const targets = tasksWithStatus(statuses);
    if (targets.length === 0) return;
    setBulkBusy(true);
    try {
      const results = await Promise.allSettled(targets.map((task) => downloadsApi.control(task.taskId, action)));
      const ok = results.filter((result) => result.status === "fulfilled").length;
      if (ok > 0) toast.success(`${label}：${ok} 个任务`);
      if (ok < targets.length) toast.warning(`${targets.length - ok} 个任务状态已变化，未执行`);
      await downloads.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `${label}失败`);
    } finally {
      setBulkBusy(false);
      setConfirmCancelAll(false);
    }
  };

  const exportTasks = (): void => {
    const payload = {
      exportedAt: new Date().toISOString(),
      stats: stats() ?? null,
      tasks: filtered(),
    };
    downloadText("flu-downloads.json", JSON.stringify(payload, null, 2), "application/json");
    toast.success("任务列表已导出");
  };

  const copyErrors = (): void => {
    const failed = tasksWithStatus(["failed"]);
    if (failed.length === 0) return;
    const text = failed.map((task) => `${task.dest}\n${task.error ?? "未知错误"}`).join("\n\n");
    void copyText(text).then((ok) => ok ? toast.success("失败原因已复制") : toast.error("复制失败"));
  };

  const tasks = createMemo(() => {
    const current = data();
    if (!current) return [];
    return current.tasks
      .slice()
      .sort((a, b) => {
        const rank = (t: { status: string }): number =>
          t.status === "downloading" ? 0 : t.status === "pending" ? 1 : t.status === "paused" ? 2 : t.status === "failed" ? 3 : 4;
        return rank(a) - rank(b);
      });
  });

  const stats = () => data()?.stats;

  const filtered = createMemo(() => {
    let list = tasks();
    const status = statusFilter();
    if (status === "downloading") list = list.filter((t) => ["downloading", "pending"].includes(t.status));
    else if (status !== "all") list = list.filter((t) => t.status === status);
    const q = query().trim().toLowerCase();
    if (q) list = list.filter((t) => t.dest.toLowerCase().includes(q) || t.kind.toLowerCase().includes(q));
    return list;
  });

  // Drop cached heights for tasks that left the list so the map cannot grow
  // without bound over a long session.
  createEffect(() => {
    const present = new Set(tasks().map((task) => task.taskId));
    for (const taskId of [...measuredHeights.keys()]) {
      if (!present.has(taskId)) measuredHeights.delete(taskId);
    }
  });

  const layout = createMemo<RowLayout>(() => {
    layoutVersion();
    return createRowLayout(filtered().map((task) => task.taskId), measuredHeights);
  });

  // Keep the row at the top of the viewport anchored when rows above it grow
  // or shrink (wrapped filenames, narrow window, streamed error text).
  let previousLayout: RowLayout | undefined;
  createEffect(() => {
    const next = layout();
    const previous = previousLayout;
    previousLayout = next;
    if (pendingHeightChanges.size === 0) return;
    const updates: HeightUpdate[] = [];
    for (const taskId of pendingHeightChanges) {
      const height = measuredHeights.get(taskId);
      if (height !== undefined) updates.push({ taskId, height });
    }
    pendingHeightChanges.clear();
    const el = listRef;
    if (!previous || !el) return;
    const current = el.scrollTop;
    const delta = computeScrollAnchorDelta(previous, updates, current);
    if (delta === 0) return;
    const nextScrollTop = Math.max(0, current + delta);
    el.scrollTop = nextScrollTop;
    setScrollTop(nextScrollTop);
  });

  const hasRows = createMemo(() => filtered().length > 0);

  // Measure the scroll viewport so the window adapts to resized windows.
  createEffect(() => {
    void hasRows();
    void downloads.isLoading;
    void downloads.error;
    const el = listRef;
    if (!el) return;
    const measure = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    onCleanup(() => observer.disconnect());
  });

  // Changing the filter or search query shows a different list from the top.
  createEffect(() => {
    statusFilter();
    query();
    if (listRef) listRef.scrollTop = 0;
    setScrollTop(0);
  });

  // The virtual list is excluded from the shared reveal motion.
  createEffect(on(statusFilter, () => {
    if (listRef) animateSurface(listRef, { opacity: 0.4 }, { opacity: 1 }, "glide", 220);
  }, { defer: true }));

  const virtual = createMemo(() => {
    const currentLayout = layout();
    const maxScrollTop = Math.max(0, currentLayout.totalHeight - viewportHeight());
    const clampedScrollTop = Math.min(scrollTop(), maxScrollTop);
    return computeVirtualRange(currentLayout, clampedScrollTop, viewportHeight(), OVERSCAN_ROWS);
  });
  const visibleTasks = createMemo(() => {
    const range = virtual();
    return filtered().slice(range.startIndex, range.endIndex);
  });

  return (
    <div class="fabric-page page page--downloads">
      <PageHeader
        title={NAV_NAMES.downloads}
        description="游戏文件、组件库与资源文件的实时任务；历史记录不会丢失。"
        meta={
          <span class="page-meta">
            <span class="dl-live"><span class="dl-live__dot" />实时</span>
            <strong>{stats() ? stats()!.active + stats()!.queued : 0}</strong> 个进行中
            <span class="home-hero__dot" />
            <strong>{stats()?.completedTotal ?? 0}</strong> 个已完成
          </span>
        }
        actions={
          <Tip label="刷新任务列表">
            <Button variant="ghost" icon={<AppIcon name="sync" size={16} />} onClick={() => void downloads.refetch()} loading={downloads.isFetching}>
              刷新
            </Button>
          </Tip>
        }
      />

      <dl class="dl-stats" aria-label="下载概况">
        <Stat label="进行中 / 排队" value={stats() ? String(stats()!.active + stats()!.queued) : "—"} tone="accent" />
        <Stat label="总速度" value={stats() ? fmtSpeed(stats()!.aggregateSpeedBps) : "—"} />
        <Stat label="已完成" value={stats() ? String(stats()!.completedTotal) : "—"} />
        <Stat label="失败" value={stats() ? String(stats()!.failedTotal) : "—"} tone={stats()?.failedTotal ? "danger" : undefined} />
      </dl>

      <ActiveInstalls installs={installs()} instances={settledData(instances) ?? []} navigate={navigate} />

      <div class="dl-controls">
        <div class="dl-filters" role="group" aria-label="按状态筛选">
          <Segmented options={FILTER_OPTIONS} value={statusFilter()} onChange={setStatusFilter} ariaLabel="按状态筛选" size="sm" />
        </div>
        <SearchInput value={query()} onInput={setQuery} placeholder="筛选文件或类型…" label="筛选下载任务" size="sm" class="dl-search" />
      </div>

      <Show when={tasks().length > 0 || bulkBusy()}>
      <div class="dl-bulk" role="toolbar" aria-label="批量任务操作">
        <span class="dl-bulk__label"><AppIcon name="list_alt" size={14} />批量</span>
        <Button
          size="sm"
          variant="soft"
          disabled={bulkBusy() || tasksWithStatus(["downloading"]).length === 0}
          loading={bulkBusy()}
          onClick={() => void bulkControl("pause", ["downloading"], "已暂停")}
        >
          暂停全部
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={bulkBusy() || tasksWithStatus(["paused"]).length === 0}
          onClick={() => void bulkControl("resume", ["paused"], "已继续")}
        >
          继续全部
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={bulkBusy() || tasksWithStatus(["downloading", "paused", "pending"]).length === 0}
          onClick={() => setConfirmCancelAll(true)}
        >
          取消进行中
        </Button>
        <Show when={query() || statusFilter() !== "all"}>
          <Button size="sm" variant="link" onClick={() => { setQuery(""); setStatusFilter("all"); }}>清除筛选</Button>
        </Show>
        <span class="dl-bulk__spacer" />
        <Button size="sm" variant="ghost" disabled={tasksWithStatus(["failed"]).length === 0} onClick={copyErrors}>复制失败原因</Button>
        <Button size="sm" variant="ghost" icon={<AppIcon name="download" size={14} />} disabled={filtered().length === 0} onClick={exportTasks}>导出列表</Button>
      </div>
      </Show>

      <Show when={downloads.isLoading}>
        <div class="fk-card dl-skeleton" aria-busy="true">
          <For each={[0, 1, 2, 3]}>
            {() => (
              <div class="dl-skeleton__row">
                <Skeleton width={28} height={28} radius={6} />
                <div class="dl-skeleton__lines"><Skeleton width="32%" height={11} /><Skeleton width="100%" height={5} radius={999} /></div>
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={downloads.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void downloads.refetch()} title="无法载入下载任务" />}
      </Show>

      <Show when={!downloads.isLoading && !downloads.error && filtered().length === 0}>
        <EmptyState
          icon={<AppIcon name="cloud_off" size={26} />}
          title={
            tasks().length === 0
              ? "暂无下载任务"
              : statusFilter() === "downloading"
                ? "当前没有进行中的下载"
                : "没有匹配的任务"
          }
          description={
            tasks().length === 0
              ? "启动实例或修复游戏时，文件下载任务会实时显示在这里。"
              : statusFilter() === "downloading"
                ? "已结束的任务仍保留在「全部」「已完成」等筛选中，不会丢失。"
                : "试试换个关键词或清除筛选。"
          }
          action={
            statusFilter() !== "all" ? (
              <Button variant="soft" size="sm" onClick={() => setStatusFilter("all")}>查看全部任务</Button>
            ) : query() ? (
              <Button variant="soft" size="sm" onClick={() => setQuery("")}>清除搜索</Button>
            ) : undefined
          }
        />
      </Show>

      <Show when={!downloads.isLoading && !downloads.error && filtered().length > 0}>
        <section class="fk-card dl-list" aria-label="下载任务">
          <header class="dl-list__head">
            <div class="dl-list__title">
              <h2>{FILTERS.find((f) => f.key === statusFilter())?.label ?? "全部"}任务</h2>
              <span class="dl-list__count">{filtered().length}</span>
            </div>
            <Show when={stats() && stats()!.active > 0}>
              <Badge size="sm" tone="accent" busy>{stats()!.active} 个下载中</Badge>
            </Show>
          </header>
          <div
            ref={(el) => { listRef = el; }}
            class="dl-list__scroll"
            role="list"
            aria-label="下载任务列表"
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            <Show when={virtual().topSpacerHeight > 0}>
              <div aria-hidden="true" style={{ height: `${virtual().topSpacerHeight}px` }} />
            </Show>
            <For each={visibleTasks()}>
              {(task) => (
                <div role="listitem">
                  <DownloadTaskRow task={task} onControl={onControl} onHeight={recordHeight} />
                </div>
              )}
            </For>
            <Show when={virtual().bottomSpacerHeight > 0}>
              <div aria-hidden="true" style={{ height: `${virtual().bottomSpacerHeight}px` }} />
            </Show>
          </div>
        </section>
      </Show>

      <DownloadTrendPanel />

      <OfficialMore page="downloads" label="下载工具" />

      <Confirm
        open={confirmCancelAll()}
        onClose={() => setConfirmCancelAll(false)}
        title="取消所有进行中的下载？"
        message={<p>任务会停止，但已下载的部分文件与历史记录仍会保留。</p>}
        danger
        confirmText="取消任务"
        loading={bulkBusy()}
        onConfirm={() => void bulkControl("cancel", ["downloading", "paused", "pending"], "已取消")}
      />
    </div>
  );
}

function Stat(props: { label: string; value: string; tone?: "accent" | "danger" }) {
  return (
    <div class="dl-stat" data-tone={props.tone}>
      <div>
        <dt>{props.label}</dt>
        <dd>{props.value}</dd>
      </div>
    </div>
  );
}

/** "下载中心" 正在安装的实例（聚合 install.progress 事件） */
function ActiveInstalls(props: {
  installs: Record<string, InstallationSnapshot>;
  instances: InstanceDto[];
  navigate: (to: string) => void;
}) {
  const live = () => Object.values(props.installs).filter((s) => INSTALL_LIVE_PHASES.includes(s.phase));

  return (
    <Show when={live().length > 0}>
      <section class="fk-card install-live" aria-label="正在安装的实例">
        <header class="install-live__head">
          <div class="home-card-head">
            <span class="home-card-head__icon"><AppIcon name="download" size={17} /></span>
            <div>
              <h2>正在安装的实例</h2>
              <p>安装进度由后台实时推送</p>
            </div>
          </div>
          <Badge size="sm" tone="accent" busy>{live().length} 个</Badge>
        </header>
        <For each={live()}>
          {(s) => {
            const inst = () => props.instances.find((i) => i.id === s.instanceId);
            const determinate = () => (["DOWNLOADING", "PAUSED"].includes(s.phase) && s.totalBytes > 0) || (s.phase === "PREPARING" && s.totalBytes > 0);
            const tone = () => {
              const color = installPhaseColor(s.phase);
              return color === "error" ? "danger" as const : color === "warning" ? "warning" as const : color === "success" ? "success" as const : "accent" as const;
            };
            return (
              <div class="install-live__row">
                <div class="install-live__top">
                  <div class="install-live__name">
                    <span>{inst()?.name ?? "实例"}</span>
                    <small>{inst() ? `Minecraft ${inst()!.minecraftVersion}${inst()!.loader !== "vanilla" ? ` · ${inst()!.loader}` : ""}` : ""}</small>
                  </div>
                  <Badge size="sm" tone={tone()} busy={!["PAUSED", "FAILED"].includes(s.phase)}>{INSTALL_PHASE_LABEL[s.phase]}</Badge>
                </div>
                <ProgressBar
                  value={determinate() ? s.progressPct : null}
                  indeterminate={!determinate()}
                  tone={tone()}
                  size="sm"
                  label={`${inst()?.name ?? "实例"} 安装进度`}
                />
                <Show when={s.message}>
                  <p class="install-live__message">{s.message}</p>
                </Show>
                <div class="install-live__foot">
                  <span>
                    {s.totalBytes > 0 ? `${fmtBytes(s.downloadedBytes)} / ${fmtBytes(s.totalBytes)}` : "正在计算安装大小…"}
                  </span>
                  <div class="install-live__actions">
                    <Show when={s.speedBps > 0}><span>{fmtSpeed(s.speedBps)}</span></Show>
                    <Button size="sm" variant="ghost" onClick={() => props.navigate(`/instances/${s.instanceId}`)}>查看详情</Button>
                  </div>
                </div>
              </div>
            );
          }}
        </For>
      </section>
    </Show>
  );
}
