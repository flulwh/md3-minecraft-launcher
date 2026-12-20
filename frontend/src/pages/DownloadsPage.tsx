import { Box } from "../ui";
import { Button } from "../ui";
import { Chip } from "../ui";
import { Card } from "../ui";
import { InputBase } from "../ui";
import { LinearProgress } from "../ui";
import { Paper } from "../ui";
import { Skeleton } from "../ui";
import { Typography } from "../ui";
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { PageHeader } from "../design-system/PageHeader";
import { StateView } from "../design-system/StateView";
import { DownloadTaskRow, type DownloadControlAction } from "../components/DownloadTaskRow";
import {
  computeScrollAnchorDelta,
  computeVirtualRange,
  createRowLayout,
  type HeightUpdate,
  type RowLayout,
} from "../components/downloadListLayout";
import { installStore } from "../stores/installStore";
import { useDownloadControl, useDownloads, useInstances } from "../hooks/queries";
import { fmtBytes, fmtSpeed } from "../lib/format";
import { INSTALL_LIVE_PHASES, INSTALL_PHASE_LABEL, installPhaseColor } from "../lib/installPhase";
import type { InstallationSnapshot, InstanceDto } from "../api/types";

type StatusFilter = "all" | "downloading" | "paused" | "completed" | "failed" | "cancelled";

const FILTERS: Array<{ key: StatusFilter; label: string; hint: string }> = [
  { key: "all", label: "全部", hint: "包含进行中与历史任务" },
  { key: "downloading", label: "进行中", hint: "仅显示正在下载或排队的任务" },
  { key: "paused", label: "已暂停", hint: "仅显示已暂停的任务" },
  { key: "completed", label: "已完成", hint: "仅显示已完成的历史任务" },
  { key: "failed", label: "失败", hint: "仅显示失败的历史任务" },
  { key: "cancelled", label: "已取消", hint: "仅显示已取消的历史任务" },
];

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

  const tasks = createMemo(() => {
    if (!downloads.data) return [];
    return downloads.data.tasks
      .slice()
      .sort((a, b) => {
        const rank = (t: { status: string }): number =>
          t.status === "downloading" ? 0 : t.status === "pending" ? 1 : t.status === "paused" ? 2 : t.status === "failed" ? 3 : 4;
        return rank(a) - rank(b);
      });
  });

  const stats = () => downloads.data?.stats;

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
    const delta = computeScrollAnchorDelta(previous, updates, el.scrollTop);
    if (delta === 0) return;
    const nextScrollTop = Math.max(0, el.scrollTop + delta);
    el.scrollTop = nextScrollTop;
    setScrollTop(nextScrollTop);
  });

  // Measure the scroll viewport so the window adapts to resized windows.
  createEffect(() => {
    void filtered().length;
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
    <Box class="fabric-page fabric-page--downloads" sx={{ p: 3, maxWidth: 1000, mx: "auto" }}>
      <PageHeader title="下载" description="游戏文件、组件库与资源的实时下载任务" />

      <Box component="dl" aria-label="下载概况" sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, m: 0, mb: 3, borderTop: 1, borderBottom: 1, borderColor: "divider" }}>
        <Stat label="进行中 / 排队" value={stats() ? String(stats()!.active + stats()!.queued) : "—"} />
        <Stat label="总速度" value={stats() ? fmtSpeed(stats()!.aggregateSpeedBps) : "—"} />
        <Stat label="已完成" value={stats() ? String(stats()!.completedTotal) : "—"} />
        <Stat label="失败" value={stats() ? String(stats()!.failedTotal) : "—"} />
      </Box>

      <ActiveInstalls installs={installs()} instances={instances.data ?? []} navigate={navigate} />

      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, mb: 1.5, flexWrap: "wrap" }}>
        <Box role="group" aria-label="按状态筛选" sx={{ display: "flex", gap: .5, flexWrap: "wrap" }}>
          <For each={FILTERS}>
            {(f) => (
              <Button size="small" aria-pressed={statusFilter() === f.key} title={f.hint} onClick={() => setStatusFilter(f.key)}
                sx={{ color: statusFilter() === f.key ? "primary.main" : "text.secondary", borderRadius: "4px", fontWeight: statusFilter() === f.key ? 700 : 500, bgcolor: statusFilter() === f.key ? "action.selected" : "transparent" }}>
                {f.label}
              </Button>
            )}
          </For>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 200, border: 1, borderColor: "divider", borderRadius: "4px", px: 1.2, py: .4 }}>
          <AppIcon name="search" size={18} />
          <InputBase placeholder="筛选文件或类型…" value={query()} onChange={(e) => setQuery(e.target.value)}
            inputProps={{ "aria-label": "筛选下载任务" }} sx={{ flex: 1, fontSize: 13 }} />
        </Box>
      </Box>

      <StateView
        loading={downloads.isLoading}
        error={downloads.error}
        onRetry={() => void downloads.refetch()}
        skeleton={
          <Card>
            <For each={[1, 2, 3]}>
              {(n) => (
                <Box sx={{ px: 2, py: 2, borderBottom: 1, borderColor: "divider" }}>
                  <Skeleton height={28} />
                  <Skeleton height={8} />
                </Box>
              )}
            </For>
          </Card>
        }
        empty={filtered().length === 0}
        emptyIcon="cloud_off"
        emptyTitle={
          tasks().length === 0
            ? "暂无下载任务"
            : statusFilter() === "downloading"
              ? "当前没有进行中的下载"
              : "没有匹配的任务"
        }
        emptyDescription={
          tasks().length === 0
            ? "启动实例或修复游戏时，文件下载任务会实时显示在这里"
            : statusFilter() === "downloading"
              ? "已结束的任务仍保留在「全部」「已完成」等筛选中，不会丢失"
              : undefined
        }
        emptyAction={
          statusFilter() === "downloading" && tasks().length > 0 ? (
            <Button variant="contained" onClick={() => setStatusFilter("all")}>
              查看全部任务
            </Button>
          ) : undefined
        }
      >
        <Paper
          ref={listRef}
          role="list"
          onScroll={(e: Event) => setScrollTop((e.currentTarget as HTMLDivElement).scrollTop)}
          sx={{
            maxHeight: "min(60vh, 640px)",
            overflowY: "auto",
            overflowX: "hidden",
            overscrollBehavior: "contain",
          }}
        >
          <Show when={virtual().topSpacerHeight > 0}>
            <Box aria-hidden style={{ height: `${virtual().topSpacerHeight}px` }} />
          </Show>
          <For each={visibleTasks()}>
            {(task) => (
              <Box role="listitem" sx={{ minWidth: 0 }}>
                <DownloadTaskRow task={task} onControl={onControl} onHeight={recordHeight} />
              </Box>
            )}
          </For>
          <Show when={virtual().bottomSpacerHeight > 0}>
            <Box aria-hidden style={{ height: `${virtual().bottomSpacerHeight}px` }} />
          </Show>
        </Paper>
      </StateView>
    </Box>
  );
}

function Stat(props: { label: string; value: string }) {
  return (
    <Box sx={{ py: 1.75, pr: 2, minWidth: 0 }}>
      <Typography component="dt" sx={{ color: "text.secondary", fontSize: 12 }}>{props.label}</Typography>
      <Typography component="dd" sx={{ m: 0, mt: .4, fontSize: 19, lineHeight: 1.25, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{props.value}</Typography>
    </Box>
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
      <Card sx={{ mb: 2.5, overflow: "hidden" }}>
        <Box sx={{ px: 2.5, pt: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 1 }}>
            <AppIcon name="download" size={18} />
            正在安装的实例
          </Typography>
        </Box>
        <For each={live()}>
          {(s) => {
            const inst = () => props.instances.find((i) => i.id === s.instanceId);
            const phase = () => (s.phase === "DOWNLOADING" ? "download" : "other");
            // Loader build (PREPARING) reports live byte progress from the adapter,
            // so render a determinate bar once the expected size is known.
            const determinate = () => phase() === "download" || (s.phase === "PREPARING" && s.totalBytes > 0);
            const meta = () => {
              const i = inst();
              return i ? `· ${i.minecraftVersion}${i.loader !== "vanilla" ? ` · ${i.loader}` : ""}` : "";
            };
            return (
              <Box sx={{ px: 2.5, py: 2, borderTop: 1, borderColor: "divider" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {inst()?.name ?? "实例"}
                      <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
                        {" "}
                        {meta()}
                      </Box>
                    </Typography>
                  </Box>
                  <Chip size="small" label={INSTALL_PHASE_LABEL[s.phase]} color={installPhaseColor(s.phase)} />
                </Box>
                <Show when={determinate()} fallback={<LinearProgress variant="indeterminate" sx={{ mb: 1 }} />}>
                  <LinearProgress variant="determinate" value={s.progressPct} sx={{ mb: 1 }} />
                </Show>
                <Show when={s.message}>
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 0.5 }}>
                    {s.message}
                  </Typography>
                </Show>
                <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {s.totalBytes > 0
                      ? `${fmtBytes(s.downloadedBytes)} / ${fmtBytes(s.totalBytes)}`
                      : "正在计算安装大小…"}
                  </Typography>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                    <Show when={s.speedBps > 0}>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        {fmtSpeed(s.speedBps)}
                      </Typography>
                    </Show>
                    <Button size="small" onClick={() => props.navigate(`/instances/${s.instanceId}`)}>
                      查看详情
                    </Button>
                  </Box>
                </Box>
              </Box>
            );
          }}
        </For>
      </Card>
    </Show>
  );
}
