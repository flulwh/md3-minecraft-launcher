import { Box } from "../ui";
import { IconButton } from "../ui";
import { LinearProgress } from "../ui";
import { Tooltip } from "../ui";
import { Typography } from "../ui";
import { Show, onCleanup, onMount } from "solid-js";
import type { DownloadTaskSnapshot } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { basename, fmtBytes, fmtEta, fmtSpeed } from "../lib/format";
import { downloadStore } from "../stores/downloadStore";

const KIND_META: Record<string, { icon: string; label: string }> = {
  client: { icon: "sports_esports", label: "游戏本体" },
  "client-mappings": { icon: "description", label: "映射表" },
  library: { icon: "extension", label: "组件库" },
  native: { icon: "memory", label: "本地库" },
  "asset-index": { icon: "list_alt", label: "资源索引" },
  asset: { icon: "image", label: "资源文件" },
  "log-config": { icon: "receipt_long", label: "日志配置" },
  "java-runtime": { icon: "coffee", label: "Java 运行时" },
  loader: { icon: "puzzle", label: "加载器" },
  other: { icon: "file_download", label: "其他" },
};

const STATUS_LABEL: Record<string, string> = {
  pending: "等待中",
  downloading: "下载中",
  paused: "已暂停",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

const STATUS_COLOR: Record<string, string> = {
  pending: "text.secondary",
  downloading: "primary.main",
  paused: "warning.main",
  completed: "success.main",
  failed: "error.main",
  cancelled: "text.secondary",
};

const FALLBACK_META = { icon: "file_download", label: "其他" };

export type DownloadControlAction = "pause" | "resume" | "cancel";

interface DownloadTaskRowProps {
  task: DownloadTaskSnapshot;
  /** Shared control callback: one mutation lives on the page, not in every row. */
  onControl: (taskId: string, action: DownloadControlAction) => void;
  /** Reports the row's rendered height so the virtual list can track variable row heights. */
  onHeight?: (taskId: string, height: number) => void;
}

export function DownloadTaskRow(props: DownloadTaskRowProps) {
  // Subscribe only to this task's live progress so each progress frame only
  // updates this row instead of the whole page. This keeps the list smooth
  // (and other pages responsive) while batch asset downloads stream in.
  const live = downloadStore((s) => s.overrides[props.task.taskId]);
  // Progress frames contain counters, not the file path; keep API metadata.
  const t = (): DownloadTaskSnapshot => {
    const l = live();
    return l ? { ...props.task, ...l, dest: props.task.dest } : props.task;
  };
  const meta = () => KIND_META[t().kind] ?? FALLBACK_META;
  const indeterminate = () =>
    (t().status === "pending" || t().status === "downloading") && t().totalBytes === null;

  // Rows grow when a long filename/error wraps or the window narrows, so the
  // list measures the real rendered height instead of assuming a fixed one.
  let rowRef: HTMLDivElement | undefined;
  let measuredTaskId: string | undefined;
  let lastReportedHeight = 0;
  const reportHeight = (raw: number): void => {
    if (!Number.isFinite(raw) || raw <= 0) return;
    const taskId = t().taskId;
    if (measuredTaskId !== taskId) {
      measuredTaskId = taskId;
      lastReportedHeight = 0;
    }
    if (Math.abs(raw - lastReportedHeight) < 0.5) return;
    lastReportedHeight = raw;
    props.onHeight?.(taskId, raw);
  };

  onMount(() => {
    const el = rowRef;
    if (!el) return;
    reportHeight(el.getBoundingClientRect().height);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const borderBox = entry.borderBoxSize?.[0];
      reportHeight(borderBox ? borderBox.blockSize : entry.contentRect.height);
    });
    observer.observe(el);
    onCleanup(() => observer.disconnect());
  });

  return (
    <Box
      ref={(el: HTMLDivElement) => {
        rowRef = el;
      }}
      data-download-row=""
      data-download-task-id={t().taskId}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "auto minmax(0,1fr)", sm: "auto minmax(0,1fr) auto" },
        gap: { xs: 1, md: 2 },
        alignItems: "center",
        py: 1.25,
        px: 2,
        borderBottom: 1,
        borderColor: "divider",
        minWidth: 0,
        boxSizing: "border-box",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0 }}>
        <Box
          sx={{
            width: 34,
            height: 34,
            flexShrink: 0,
            borderRadius: 2,
            bgcolor: "secondary.container",
            color: "secondary.onContainer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AppIcon name={meta().icon} size={18} />
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
            {meta().label}
          </Typography>
          <Tooltip title={t().dest}>
            <Typography
              variant="caption"
              sx={{
                color: "text.secondary",
                display: "block",
                lineHeight: 1.35,
                whiteSpace: "normal",
                overflowWrap: "anywhere",
                wordBreak: "break-word",
                minWidth: 0,
              }}
            >
              {basename(t().dest)}
              {t().error ? ` · ${t().error}` : ""}
            </Typography>
          </Tooltip>
        </Box>
      </Box>

      <Box sx={{ minWidth: 0 }}>
        <LinearProgress
          variant={indeterminate() ? "indeterminate" : "determinate"}
          value={Math.min(100, Math.max(0, t().progressPct))}
          color={t().status === "failed" ? "error" : t().status === "paused" ? "warning" : "primary"}
          sx={{ mb: 0.5 }}
        />
        <Box sx={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", columnGap: 1, rowGap: 0.25, typography: "caption", color: "text.secondary", minWidth: 0 }}>
          <span style={{ "white-space": "nowrap" }}>
            {fmtBytes(t().receivedBytes)}
            {t().totalBytes !== null ? ` / ${fmtBytes(t().totalBytes)}` : ""}
          </span>
          <Show when={t().status === "downloading"}>
            <span style={{ "white-space": "nowrap" }}>
              {fmtSpeed(t().speedBps)} · 剩余 {fmtEta(t().etaSec)}
            </span>
          </Show>
        </Box>
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, justifyContent: "flex-end", minWidth: 0, gridColumn: { xs: "1 / -1", sm: "auto" } }}>
        <Typography variant="caption" sx={{ width: 52, textAlign: "right", whiteSpace: "nowrap", color: STATUS_COLOR[t().status] ?? "text.secondary", fontWeight: 600 }}>
          {STATUS_LABEL[t().status] ?? t().status}
        </Typography>
        <Show when={t().status === "downloading"}>
          <>
            <Tooltip title="暂停">
              <IconButton aria-label={`暂停 ${basename(t().dest)}`} onClick={() => props.onControl(t().taskId, "pause")}>
                <AppIcon name="pause" size={18} />
              </IconButton>
            </Tooltip>
            <Tooltip title="取消">
              <IconButton aria-label={`取消 ${basename(t().dest)}`} onClick={() => props.onControl(t().taskId, "cancel")}>
                <AppIcon name="close" size={18} />
              </IconButton>
            </Tooltip>
          </>
        </Show>
        <Show when={t().status === "paused"}>
          <>
            <Tooltip title="继续">
              <IconButton aria-label={`继续 ${basename(t().dest)}`} onClick={() => props.onControl(t().taskId, "resume")}>
                <AppIcon name="play_arrow" filled size={18} />
              </IconButton>
            </Tooltip>
            <Tooltip title="取消">
              <IconButton aria-label={`取消 ${basename(t().dest)}`} onClick={() => props.onControl(t().taskId, "cancel")}>
                <AppIcon name="close" size={18} />
              </IconButton>
            </Tooltip>
          </>
        </Show>
      </Box>
    </Box>
  );
}
