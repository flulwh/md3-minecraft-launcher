import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { usePageActive } from "../layout/pageActivity";
import { AppIcon } from "../design-system/AppIcon";
import type { LogLine } from "../stores/logStore";
import { logStore } from "../stores/logStore";
import { gameLogsApi } from "../api/launcherApi";
import { useInstance } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { Badge, Button, Confirm, IconButton, Select, Switch, TextInput, Tip } from "../fabrickit";

function levelClass(level: string): string {
  const key = levelKey(level);
  return key === "info" ? "" : `is-${key}`;
}

function levelKey(level: string): "error" | "warn" | "debug" | "info" {
  const normalized = level.toUpperCase();
  if (normalized.includes("ERROR") || normalized.includes("FATAL")) return "error";
  if (normalized.includes("WARN")) return "warn";
  if (normalized.includes("DEBUG") || normalized.includes("TRACE")) return "debug";
  return "info";
}

function levelOf(message: string): string {
  const match = message.match(/\b(ERROR|FATAL|WARN|WARNING|DEBUG|TRACE|INFO)\b/i);
  return match?.[1]?.toUpperCase() ?? "INFO";
}

export function LogViewer(props: { instanceId: string }) {
  const lines = logStore((s) => s.lines[props.instanceId]);
  const instance = useInstance(() => props.instanceId);
  let scrollRef: HTMLDivElement | undefined;
  const [autoScroll, setAutoScroll] = createSignal(true);
  const [fileLog, setFileLog] = createSignal<{ name: string; text: string } | null>(null);
  const [filter, setFilter] = createSignal("");
  const [level, setLevel] = createSignal("all");
  const [shareOpen, setShareOpen] = createSignal(false);
  const [sharing, setSharing] = createSignal(false);

  const pageActive = usePageActive();
  createEffect(() => {
    if (!pageActive()) return;
    void lines();
    if (autoScroll() && scrollRef) scrollRef.scrollTop = scrollRef.scrollHeight;
  });

  const onScroll = (): void => {
    const el = scrollRef;
    if (!el) return;
    setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
  };

  const copyAll = async (): Promise<void> => {
    const text = fileLog() ? fileLog()!.text : (lines() ?? []).map((line: LogLine) => line.message).join("\n");
    await window.launcher?.writeText(text);
    toast.success("日志已复制到剪贴板");
  };

  const shareLog = async (): Promise<void> => {
    if (sharing()) return;
    setSharing(true);
    try {
      const result = await gameLogsApi.share(props.instanceId);
      await window.launcher?.writeText(result.url);
      toast.success(`日志已上传，链接已复制：${result.url}`);
      setShareOpen(false);
      if (window.launcher?.openExternal) void window.launcher.openExternal(result.url);
      else window.open(result.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "上传日志失败");
    } finally {
      setSharing(false);
    }
  };

  const [loadingFile, setLoadingFile] = createSignal(false);
  const loadLatest = async (): Promise<void> => {
    if (loadingFile()) return;
    setLoadingFile(true);
    try {
      const text = await gameLogsApi.latestText(props.instanceId);
      setFileLog({ name: "latest.log", text });
      setAutoScroll(true);
    } catch {
      toast.error("无法读取 latest.log（可能尚未启动过游戏）");
    } finally {
      setLoadingFile(false);
    }
  };

  const allLines = createMemo((): Array<{ level: string; message: string }> => {
    if (fileLog()) return fileLog()!.text.split(/\r?\n/).filter((l) => l.length > 0).map((message) => ({ level: levelOf(message), message }));
    return lines() ?? [];
  });
  const shown = createMemo((): Array<{ level: string; message: string }> => {
    const q = filter().trim().toLowerCase();
    const wanted = level();
    return allLines().filter((line) => {
      if (wanted !== "all" && levelKey(levelOf(line.message)) !== wanted) return false;
      return !q || line.message.toLowerCase().includes(q);
    });
  });

  return (
    <section class="fk-card log-panel" aria-label="游戏日志">
      <header class="log-panel__head">
        <span class="detail-card-head__icon"><AppIcon name="terminal" size={16} /></span>
        <div class="log-panel__title">
          <h2>实时日志</h2>
          <Show when={!fileLog()} fallback={<p>文件日志 {fileLog()!.name} · {shown().length} 行</p>}>
            <p>本次会话的输出 · {lines()?.length ?? 0} 行</p>
          </Show>
        </div>
        <Show when={(lines()?.length ?? 0) > 0}>
          <Badge size="sm" tone="accent" busy>{lines()!.length} 行</Badge>
        </Show>
        <div class="log-panel__actions">
          <Show when={fileLog()}>
            <Button size="sm" variant="ghost" icon={<AppIcon name="podcasts" size={14} />} onClick={() => setFileLog(null)}>返回实时</Button>
          </Show>
          <Button size="sm" variant="ghost" icon={<AppIcon name="article" size={14} />} loading={loadingFile()} disabled={loadingFile()} onClick={() => void loadLatest()}>读取 latest.log</Button>
          <Tip label="打开日志目录"><IconButton size="sm" label="打开日志目录" onClick={() => { void window.launcher?.revealItem(`${instance.data?.gameDir ?? ""}/logs`); }}><AppIcon name="folder_open" size={14} /></IconButton></Tip>
          <Tip label="打开崩溃报告"><IconButton size="sm" label="打开崩溃报告" onClick={() => { void window.launcher?.revealItem(`${instance.data?.gameDir ?? ""}/crash-reports`); }}><AppIcon name="report" size={14} /></IconButton></Tip>
          <Button size="sm" variant="ghost" icon={<AppIcon name="content_copy" size={14} />} disabled={allLines().length === 0} onClick={() => void copyAll()}>复制全部</Button>
          <Button size="sm" variant="soft" icon={<AppIcon name="open_in_new" size={14} />} loading={sharing()} disabled={sharing()} onClick={() => setShareOpen(true)}>分享日志</Button>
          <Button size="sm" variant="ghost" icon={<AppIcon name="delete_sweep" size={14} />} disabled={(lines()?.length ?? 0) === 0} onClick={() => logStore.getState().clear(props.instanceId)}>清空</Button>
        </div>
      </header>

      <div class="log-toolbar">
        <TextInput
          value={filter()}
          onInput={(e) => setFilter(e.currentTarget.value)}
          placeholder="搜索日志内容…"
          aria-label="搜索日志"
          class="log-toolbar__search"
        />
        <Select
          value={level()}
          onChange={(value: string) => setLevel(value)}
          ariaLabel="按级别筛选"
          options={[{ value: "all", label: "全部级别" }, { value: "error", label: "错误 / 致命" }, { value: "warn", label: "警告" }, { value: "info", label: "信息" }, { value: "debug", label: "调试" }]}
        />
        <span class="log-toolbar__count">{shown().length} / {allLines().length} 行</span>
      </div>

      <div class="log-console" ref={scrollRef} onScroll={onScroll} role="log" aria-label="游戏日志" tabIndex={0}>
        <Show
          when={shown().length > 0}
          fallback={
            <div class="log-console__empty">
              <AppIcon name="terminal" size={22} />
              <span>{allLines().length > 0 ? "没有匹配当前筛选条件的日志。" : "暂无日志。启动游戏后，实时输出会显示在这里。"}</span>
            </div>
          }
        >
          <For each={shown()}>
            {(line) => {
              const cls = levelClass(line.level);
              return (
                <div class="log-line" data-level={cls.replace("is-", "") || "info"}>
                  <span class="log-line__gutter" aria-hidden="true" />
                  <span class="log-line__text">{line.message}</span>
                </div>
              );
            }}
          </For>
        </Show>
      </div>

      <footer class="log-panel__foot">
        <Switch checked={autoScroll()} onChange={setAutoScroll} label="自动滚动到最新" />
        <span class="log-panel__hint">完整历史日志位于游戏目录下的 launcher-output.log。</span>
      </footer>
      <Confirm
        open={shareOpen()}
        onClose={() => setShareOpen(false)}
        title="把 latest.log 上传到 mclo.gs？"
        confirmText="上传并复制链接"
        loading={sharing()}
        message="链接是公开的。启动器会先尽量去掉访问令牌，但仍建议上传前自己看一眼日志。服务由 mclo.gs 提供，不是本启动器保存。"
        onConfirm={() => void shareLog()}
      />
    </section>
  );
}
