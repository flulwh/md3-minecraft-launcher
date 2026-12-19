import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Card from "@mui/material/Card";
import InputBase from "@mui/material/InputBase";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Typography from "@mui/material/Typography";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppIcon } from "../design-system/AppIcon";
import { PageHeader } from "../design-system/PageHeader";
import { StateView } from "../design-system/StateView";
import { DownloadTaskRow, type DownloadControlAction } from "../components/DownloadTaskRow";
import { installStore } from "../stores/installStore";
import { useDownloadControl, useDownloads, useInstances } from "../hooks/queries";
import { fmtBytes, fmtSpeed } from "../lib/format";
import { INSTALL_LIVE_PHASES, INSTALL_PHASE_LABEL, installPhaseColor } from "../lib/installPhase";
import type { InstallationSnapshot, InstanceDto } from "../api/types";

type StatusFilter = "all" | "downloading" | "paused" | "completed" | "failed";

const FILTERS: Array<{ key: StatusFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "downloading", label: "进行中" },
  { key: "paused", label: "已暂停" },
  { key: "completed", label: "已完成" },
  { key: "failed", label: "失败" },
];

// Fixed-height rows make windowing cheap: only the rows intersecting the
// scroll viewport (plus a small overscan) exist in the DOM. A large asset
// install can produce thousands of tasks, and mounting all of them at once
// stalls rendering and makes scrolling janky.
const DOWNLOAD_ROW_HEIGHT = 64;
const OVERSCAN_ROWS = 6;
const FALLBACK_VIEWPORT_HEIGHT = 600;

export function DownloadsPage() {
  const downloads = useDownloads();
  const instances = useInstances();
  const navigate = useNavigate();
  const installs = installStore((s) => s.active);
  const control = useDownloadControl();
  const controlMutate = control.mutate;
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("downloading");
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(FALLBACK_VIEWPORT_HEIGHT);

  const onControl = useCallback(
    (taskId: string, action: DownloadControlAction) => controlMutate({ taskId, action }),
    [controlMutate],
  );

  const tasks = useMemo(() => {
    if (!downloads.data) return [];
    return downloads.data.tasks
      .slice()
      .sort((a, b) => {
        const rank = (t: { status: string }): number =>
          t.status === "downloading" ? 0 : t.status === "pending" ? 1 : t.status === "paused" ? 2 : t.status === "failed" ? 3 : 4;
        return rank(a) - rank(b);
      });
  }, [downloads.data]);

  const stats = downloads.data?.stats;

  const filtered = useMemo(() => {
    let list = tasks;
    if (statusFilter === "downloading") list = list.filter((t) => ["downloading", "pending"].includes(t.status));
    else if (statusFilter !== "all") list = list.filter((t) => t.status === statusFilter);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((t) => t.dest.toLowerCase().includes(q) || t.kind.toLowerCase().includes(q));
    return list;
  }, [tasks, statusFilter, query]);

  // Measure the scroll viewport so the window adapts to resized windows.
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [filtered.length, downloads.isLoading, Boolean(downloads.error)]);

  // Changing the filter or search query shows a different list from the top.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [statusFilter, query]);

  const totalRows = filtered.length;
  const maxScrollTop = Math.max(0, totalRows * DOWNLOAD_ROW_HEIGHT - viewportHeight);
  const windowScrollTop = Math.min(scrollTop, maxScrollTop);
  const startIndex = Math.max(0, Math.floor(windowScrollTop / DOWNLOAD_ROW_HEIGHT) - OVERSCAN_ROWS);
  const visibleCount = Math.ceil(viewportHeight / DOWNLOAD_ROW_HEIGHT) + OVERSCAN_ROWS * 2;
  const endIndex = Math.min(totalRows, startIndex + visibleCount);
  const visibleTasks = filtered.slice(startIndex, endIndex);

  return (
    <Box sx={{ p: 3, maxWidth: 1000, mx: "auto" }}>
      <PageHeader title="下载" description="游戏文件、组件库与资源的实时下载任务" />

      <Box component="dl" aria-label="下载概况" sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" }, m: 0, mb: 3, borderTop: 1, borderBottom: 1, borderColor: "divider" }}>
        <Stat label="进行中 / 排队" value={stats ? String(stats.active + stats.queued) : "—"} />
        <Stat label="总速度" value={stats ? fmtSpeed(stats.aggregateSpeedBps) : "—"} />
        <Stat label="已完成" value={stats ? String(stats.completedTotal) : "—"} />
        <Stat label="失败" value={stats ? String(stats.failedTotal) : "—"} />
      </Box>

      <ActiveInstalls installs={installs} instances={instances.data ?? []} navigate={navigate} />

      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, mb: 1.5, flexWrap: "wrap" }}>
        <Box role="group" aria-label="按状态筛选" sx={{ display: "flex", gap: .5, flexWrap: "wrap" }}>
          {FILTERS.map((f) => (
            <Button key={f.key} size="small" aria-pressed={statusFilter === f.key} onClick={() => setStatusFilter(f.key)}
              sx={{ color: statusFilter === f.key ? "primary.main" : "text.secondary", borderRadius: "4px", fontWeight: statusFilter === f.key ? 700 : 500, bgcolor: statusFilter === f.key ? "action.selected" : "transparent" }}>
              {f.label}
            </Button>
          ))}
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 200, border: 1, borderColor: "divider", borderRadius: "4px", px: 1.2, py: .4 }}>
          <AppIcon name="search" size={18} />
          <InputBase placeholder="筛选文件或类型…" value={query} onChange={(e) => setQuery(e.target.value)}
            inputProps={{ "aria-label": "筛选下载任务" }} sx={{ flex: 1, fontSize: 13 }} />
        </Box>
      </Box>

      <StateView
        loading={downloads.isLoading}
        error={downloads.error}
        onRetry={() => void downloads.refetch()}
        skeleton={
          <Card>
            {[1, 2, 3].map((n) => (
              <Box key={n} sx={{ px: 2, py: 2, borderBottom: 1, borderColor: "divider" }}>
                <Skeleton height={28} />
                <Skeleton height={8} />
              </Box>
            ))}
          </Card>
        }
        empty={filtered.length === 0}
        emptyIcon="cloud_off"
        emptyTitle={
          tasks.length === 0
            ? "暂无下载任务"
            : statusFilter === "downloading"
              ? "当前没有进行中的下载"
              : "没有匹配的任务"
        }
        emptyDescription={
          tasks.length === 0
            ? "启动实例或修复游戏时，文件下载任务会实时显示在这里"
            : statusFilter === "downloading"
              ? "所有下载任务都已完成，历史记录仍保留在「已完成」中，不会丢失"
              : undefined
        }
        emptyAction={
          statusFilter === "downloading" && tasks.length > 0 ? (
            <Button variant="contained" onClick={() => setStatusFilter("completed")}>
              查看已完成下载
            </Button>
          ) : undefined
        }
      >
        <Paper
          ref={listRef}
          role="list"
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          sx={{
            maxHeight: "min(60vh, 640px)",
            overflowY: "auto",
            overflowX: "hidden",
            overscrollBehavior: "contain",
          }}
        >
          {startIndex > 0 && <Box aria-hidden sx={{ height: startIndex * DOWNLOAD_ROW_HEIGHT }} />}
          {visibleTasks.map((task) => (
            <Box
              role="listitem"
              key={task.taskId}
              sx={{ height: DOWNLOAD_ROW_HEIGHT, overflow: "hidden" }}
            >
              <DownloadTaskRow task={task} onControl={onControl} />
            </Box>
          ))}
          {endIndex < totalRows && <Box aria-hidden sx={{ height: (totalRows - endIndex) * DOWNLOAD_ROW_HEIGHT }} />}
        </Paper>
      </StateView>
    </Box>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ py: 1.75, pr: 2, minWidth: 0 }}>
      <Typography component="dt" sx={{ color: "text.secondary", fontSize: 12 }}>{label}</Typography>
      <Typography component="dd" sx={{ m: 0, mt: .4, fontSize: 19, lineHeight: 1.25, fontWeight: 650, fontVariantNumeric: "tabular-nums" }}>{value}</Typography>
    </Box>
  );
}

/** "下载中心" 正在安装的实例（聚合 install.progress 事件） */
function ActiveInstalls({
  installs,
  instances,
  navigate,
}: {
  installs: Record<string, InstallationSnapshot>;
  instances: InstanceDto[];
  navigate: (to: string) => void;
}) {
  const live = Object.values(installs).filter((s) => INSTALL_LIVE_PHASES.includes(s.phase));
  if (live.length === 0) return null;

  return (
    <Card sx={{ mb: 2.5, overflow: "hidden" }}>
      <Box sx={{ px: 2.5, pt: 2 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 1 }}>
          <AppIcon name="download" size={18} />
          正在安装的实例
        </Typography>
      </Box>
      {live.map((s) => {
        const inst = instances.find((i) => i.id === s.instanceId);
        const phase = s.phase === "DOWNLOADING" ? "download" : "other";
        // Loader build (PREPARING) reports live byte progress from the adapter,
        // so render a determinate bar once the expected size is known.
        const determinate = phase === "download" || (s.phase === "PREPARING" && s.totalBytes > 0);
        return (
          <Box
            key={s.instanceId}
            sx={{ px: 2.5, py: 2, borderTop: 1, borderColor: "divider" }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {inst?.name ?? "实例"}
                  <Box component="span" sx={{ color: "text.secondary", fontWeight: 400 }}>
                    {" "}
                    {inst ? `· ${inst.minecraftVersion}${inst.loader !== "vanilla" ? ` · ${inst.loader}` : ""}` : ""}
                  </Box>
                </Typography>
              </Box>
              <Chip size="small" label={INSTALL_PHASE_LABEL[s.phase]} color={installPhaseColor(s.phase)} />
            </Box>
            {determinate ? (
              <LinearProgress variant="determinate" value={s.progressPct} sx={{ mb: 1 }} />
            ) : (
              <LinearProgress variant="indeterminate" sx={{ mb: 1 }} />
            )}
            {s.message ? (
              <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 0.5 }}>
                {s.message}
              </Typography>
            ) : null}
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {s.totalBytes > 0
                  ? `${fmtBytes(s.downloadedBytes)} / ${fmtBytes(s.totalBytes)}`
                  : "正在计算安装大小…"}
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                {s.speedBps > 0 && (
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {fmtSpeed(s.speedBps)}
                  </Typography>
                )}
                <Button size="small" onClick={() => navigate(`/instances/${s.instanceId}`)}>
                  查看详情
                </Button>
              </Box>
            </Box>
          </Box>
        );
      })}
    </Card>
  );
}
