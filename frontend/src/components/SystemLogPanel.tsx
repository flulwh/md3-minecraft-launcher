import { For, Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import { createVirtualizer } from "@tanstack/solid-virtual";
import { usePageActive } from "../layout/KeepAlivePages";
import { logsApi, type SystemLogEntry, type SysLogLevel } from "../api/systemApi";
import { AppIcon } from "../design-system/AppIcon";
import { toast } from "../stores/toastStore";
import { Badge, Button, ChipToggle, Spinner, Switch } from "../fabrickit";

interface FilterChip {
  value: "debug" | "info" | "warn" | "error";
  label: string;
}

/** "show at least this severity" options (backend filters by minimum rank). */
const FILTERS: FilterChip[] = [
  { value: "debug", label: "调试" },
  { value: "info", label: "信息" },
  { value: "warn", label: "警告" },
  { value: "error", label: "错误" },
];

function formatTime(t: number): string {
  const d = new Date(t);
  const p = (n: number, len = 2): string => String(n).padStart(len, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

const POLL_MS = 1500;
const TAIL_LIMIT = 600;

/**
 * Live, detailed backend log viewer (Settings → 日志). Polls the in-memory log
 * buffer via `GET /api/v1/system/logs`, appends only newly emitted entries, and
 * offers level filtering, auto-scroll, copy and clear.
 */
export function SystemLogPanel() {
  const pageActive = usePageActive();
  const [minLevel, setMinLevel] = createSignal<SysLogLevel | "all">("all");
  const [entries, setEntries] = createSignal<SystemLogEntry[]>([]);
  const [lastId, setLastId] = createSignal<number>(0);
  const [autoScroll, setAutoScroll] = createSignal(true);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");
  const [scrollEl, setScrollEl] = createSignal<HTMLDivElement>();
  let scrollRef: HTMLDivElement | undefined;

  const virtualizer = createVirtualizer({
    get count() {
      return entries().length;
    },
    getScrollElement: () => {
      const el = scrollEl();
      return el?.isConnected ? el : null;
    },
    estimateSize: () => 22,
    overscan: 12,
  });

  // Reset history when the active filter changes.
  createEffect(
    on(
      () => minLevel(),
      () => {
        setEntries([]);
        setLastId(0);
        setLoading(true);
        setAutoScroll(true);
      },
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => [minLevel(), pageActive()] as const,
      ([, active]) => {
        if (!active) return;
        let alive = true;
        let timer: number | undefined;

        const poll = async (): Promise<void> => {
          try {
            const level = minLevel() === "all" ? undefined : (minLevel() as SysLogLevel);
            const res = await logsApi.list({
              ...(level !== undefined ? { level } : {}),
              limit: TAIL_LIMIT,
              ...(lastId() > 0 ? { afterId: lastId() } : {}),
            });
            if (!alive) return;
            setError("");
            setLoading(false);
            if (res.lastId < lastId()) {
              // Ids restart with the backend process; the old cursor would hide new logs.
              setEntries([]);
              setLastId(0);
              return;
            }
            // backfill when cursor is gone (e.g. after clear or first open)
            if (res.logs.length > 0) {
              setEntries((prev) => {
                if (lastId() === 0) return res.logs;
                const last = prev.length ? prev[prev.length - 1]?.id ?? 0 : 0;
                const isAppend = res.logs.length > 0 && res.logs[0]!.id > last;
                return isAppend ? [...prev, ...res.logs] : res.logs;
              });
              setLastId((current) => Math.max(current, res.logs[res.logs.length - 1]!.id));
            }
          } catch {
            if (alive) {
              setError("日志接口不可用，请确认后端正在运行。");
              setLoading(false);
            }
          }
        };

        void poll();
        timer = window.setInterval(() => void poll(), POLL_MS);
        onCleanup(() => {
          alive = false;
          if (timer !== undefined) window.clearInterval(timer);
        });
      },
    ),
  );

  createEffect(() => {
    const count = entries().length;
    if (!autoScroll() || count === 0 || !scrollEl()?.isConnected) return;
    virtualizer.scrollToIndex(count - 1, { align: "end" });
  });

  const onScroll = (): void => {
    const el = scrollRef;
    if (!el) return;
    setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
  };

  const copyAll = async (): Promise<void> => {
    const text = entries()
      .map((entry) => `${formatTime(entry.time)} [${entry.level.toUpperCase()}]${entry.module ? ` (${entry.module})` : ""} ${entry.text}`)
      .join("\n");
    if (!text) return;
    try {
      if (window.launcher?.writeText) await window.launcher.writeText(text);
      else await navigator.clipboard.writeText(text);
      toast.success("日志已复制到剪贴板");
    } catch {
      toast.error("复制日志失败");
    }
  };

  const clear = (): void => {
    void logsApi.clear().then(() => {
      setEntries([]);
      setLastId(0);
    }).catch(() => toast.error("清空日志失败"));
  };

  return (
    <div class="system-log">
      <div class="system-log__toolbar">
        <span class="system-log__label">级别</span>
        <div class="market-chips" role="group" aria-label="日志级别">
          <ChipToggle active={minLevel() === "all"} onClick={() => setMinLevel("all")}>全部</ChipToggle>
          <For each={FILTERS}>
            {(filter) => (
              <ChipToggle active={minLevel() === filter.value} onClick={() => setMinLevel(filter.value)}>
                {filter.value === "error" ? filter.label : `${filter.label}+`}
              </ChipToggle>
            )}
          </For>
        </div>
        <span class="system-log__spacer" />
        <Button size="sm" variant="ghost" icon={<AppIcon name="content_copy" size={14} />} disabled={entries().length === 0} onClick={() => void copyAll()}>复制</Button>
        <Button size="sm" variant="ghost" icon={<AppIcon name="delete_sweep" size={14} />} disabled={entries().length === 0} onClick={clear}>清空</Button>
        <Switch checked={autoScroll()} onChange={setAutoScroll} label="自动滚动" />
      </div>

      <div
        class="log-console system-log__console"
        ref={(el) => {
          scrollRef = el;
          setScrollEl(el);
        }}
        onScroll={onScroll}
        role="log"
        aria-label="后端详细日志"
        tabIndex={0}
      >
        <Show
          when={!loading()}
          fallback={
            <div class="log-console__empty">
              <Spinner size={16} />
              <span>正在读取后端日志…</span>
            </div>
          }
        >
          <Show
            when={!error()}
            fallback={<div class="log-console__empty is-error">{error()}</div>}
          >
            <Show
              when={entries().length > 0}
              fallback={
                <div class="log-console__empty">
                  <AppIcon name="terminal" size={18} />
                  <span>暂无日志。运行安装 / 下载 / 启动后，后端的详细日志会实时出现在这里。</span>
                </div>
              }
            >
              <div class="system-log__virtual" style={{ height: `${virtualizer.getTotalSize()}px` }}>
                <For each={virtualizer.getVirtualItems()}>
                  {(item) => {
                    const entry = () => entries()[item.index];
                    return (
                      <Show when={entry()}>
                        {(row) => (
                          <div
                            class="log-line system-log__line"
                            data-level={row().level === "fatal" ? "error" : row().level}
                            data-index={item.index}
                            ref={(el) => {
                              el.dataset.index = String(item.index);
                              virtualizer.measureElement(el);
                            }}
                            style={{
                              position: "absolute",
                              top: "0",
                              left: "0",
                              width: "100%",
                              transform: `translateY(${item.start}px)`,
                            }}
                          >
                            <span class="system-log__time">{formatTime(row().time)}</span>
                            <span class="system-log__level" data-level={row().level}>{row().level.toUpperCase()}</span>
                            <span class="log-line__text"><Show when={row().module}><span class="system-log__module">{row().module}</span></Show>{row().text}</span>
                          </div>
                        )}
                      </Show>
                    );
                  }}
                </For>
              </div>
            </Show>
          </Show>
        </Show>
      </div>

      <footer class="system-log__foot">
        <Badge size="sm" tone={error() ? "danger" : "outline"} dot>{error() ? "连接中断，正在重试" : "实时刷新 · 1.5s"}</Badge>
        <span>后端进程内存日志，最多保留 5000 条；完整历史写入 logs/launcher.log。</span>
      </footer>
    </div>
  );
}
