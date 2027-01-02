import { Show, batch, createMemo, onCleanup, onMount } from "solid-js";
import type { DownloadTaskSnapshot } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { basename, fmtBytes, fmtEta, fmtSpeed } from "../lib/format";
import { downloadStore } from "../stores/downloadStore";
import { copyText } from "../lib/toolkit";
import { toast } from "../stores/toastStore";
import { Badge, IconButton, ProgressBar, Tip, type BadgeTone } from "../fabrickit";

const KIND_META: Record<string, { icon: string; label: string }> = {
  client: { icon: "sports_esports", label: "游戏本体" },
  "client-mappings": { icon: "description", label: "映射表" },
  library: { icon: "layers", label: "组件库" },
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

const STATUS_TONE: Record<string, BadgeTone> = {
  pending: "neutral",
  downloading: "accent",
  paused: "warning",
  completed: "success",
  failed: "danger",
  cancelled: "neutral",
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

// One observer serves every row, so a burst of resizes recomputes the list once.
type HeightSink = (height: number) => void;
const sinks = new Map<Element, HeightSink>();
let shared: { observer: ResizeObserver; ctor: typeof ResizeObserver } | undefined;

function observeHeight(el: Element, sink: HeightSink): () => void {
  if (shared?.ctor !== ResizeObserver) {
    sinks.clear();
    shared = {
      ctor: ResizeObserver,
      observer: new ResizeObserver((entries) => batch(() => {
        for (const entry of entries) {
          const borderBox = entry.borderBoxSize?.[0];
          sinks.get(entry.target)?.(borderBox ? borderBox.blockSize : entry.contentRect.height);
        }
      })),
    };
  }
  const { observer } = shared;
  sinks.set(el, sink);
  observer.observe(el);
  return () => {
    sinks.delete(el);
    observer.unobserve(el);
    if (sinks.size === 0) {
      observer.disconnect();
      if (shared?.observer === observer) shared = undefined;
    }
  };
}

export function DownloadTaskRow(props: DownloadTaskRowProps) {
  // Subscribe only to this task's live progress so each progress frame only
  // updates this row instead of the whole page. This keeps the list smooth
  // (and other pages responsive) while batch asset downloads stream in.
  const live = downloadStore((s) => s.overrides[props.task.taskId]);
  // Progress frames contain counters, not the file path; keep API metadata.
  const t = createMemo((): DownloadTaskSnapshot => {
    const l = live();
    return l ? { ...props.task, ...l, dest: props.task.dest } : props.task;
  });
  const meta = () => KIND_META[t().kind] ?? FALLBACK_META;
  const indeterminate = () =>
    (t().status === "pending" || t().status === "downloading") && t().totalBytes === null;
  const progressTone = () =>
    t().status === "failed" ? "danger" as const : t().status === "paused" ? "warning" as const : t().status === "completed" ? "success" as const : "accent" as const;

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
    onCleanup(observeHeight(el, reportHeight));
  });

  return (
    <div
      ref={(el) => { rowRef = el; }}
      class="dl-row"
      data-download-row=""
      data-download-task-id={t().taskId}
      data-status={t().status}
    >
      <div class="dl-row__icon" data-kind={t().kind} aria-hidden="true">
        <AppIcon name={meta().icon} size={17} />
      </div>

      <div class="dl-row__body">
        <div class="dl-row__heading">
          <span class="dl-row__kind">{meta().label}</span>
          <Badge size="sm" tone={STATUS_TONE[t().status] ?? "neutral"} busy={t().status === "downloading" || t().status === "pending"}>
            {STATUS_LABEL[t().status] ?? t().status}
          </Badge>
        </div>
        <Tip label={t().dest}>
          <span class="dl-row__file">{basename(t().dest)}</span>
        </Tip>
        <Show when={t().error}>
          <span class="dl-row__error">{t().error}</span>
        </Show>
        <ProgressBar
          class="dl-row__progress"
          value={indeterminate() ? null : Math.min(100, Math.max(0, t().progressPct))}
          indeterminate={indeterminate()}
          tone={progressTone()}
          size="sm"
          label={`${meta().label} ${Math.round(t().progressPct)}%`}
        />
        <div class="dl-row__stats">
          <span>
            {fmtBytes(t().receivedBytes)}
            {t().totalBytes !== null ? ` / ${fmtBytes(t().totalBytes)}` : ""}
          </span>
          <Show when={t().status === "downloading"}>
            <span>{fmtSpeed(t().speedBps)} · 剩余 {fmtEta(t().etaSec)}</span>
          </Show>
        </div>
      </div>

      <div class="dl-row__actions">
        <Tip label="复制文件路径">
          <IconButton
            label={`复制 ${basename(t().dest)} 的路径`}
            size="sm"
            onClick={() => void copyText(t().dest).then((ok) => ok ? toast.success("路径已复制") : toast.error("复制失败"))}
          >
            <AppIcon name="content_copy" size={15} />
          </IconButton>
        </Tip>
        <Show when={t().status === "completed" || t().status === "failed"}>
          <Tip label="在文件管理器中显示">
            <IconButton label={`显示 ${basename(t().dest)}`} size="sm" onClick={() => void window.launcher?.revealItem(t().dest)}>
              <AppIcon name="folder_open" size={15} />
            </IconButton>
          </Tip>
        </Show>
        <Show when={t().status === "downloading"}>
          <Tip label="暂停">
            <IconButton label={`暂停 ${basename(t().dest)}`} size="sm" onClick={() => props.onControl(t().taskId, "pause")}>
              <AppIcon name="pause" size={16} />
            </IconButton>
          </Tip>
          <Tip label="取消">
            <IconButton label={`取消 ${basename(t().dest)}`} size="sm" onClick={() => props.onControl(t().taskId, "cancel")}>
              <AppIcon name="close" size={16} />
            </IconButton>
          </Tip>
        </Show>
        <Show when={t().status === "paused"}>
          <Tip label="继续">
            <IconButton label={`继续 ${basename(t().dest)}`} size="sm" onClick={() => props.onControl(t().taskId, "resume")}>
              <AppIcon name="play_arrow" size={16} />
            </IconButton>
          </Tip>
          <Tip label="取消">
            <IconButton label={`取消 ${basename(t().dest)}`} size="sm" onClick={() => props.onControl(t().taskId, "cancel")}>
              <AppIcon name="close" size={16} />
            </IconButton>
          </Tip>
        </Show>
        <Show when={t().status === "completed"}>
          <AppIcon name="check_circle" size={16} class="dl-row__done" />
        </Show>
      </div>
    </div>
  );
}
