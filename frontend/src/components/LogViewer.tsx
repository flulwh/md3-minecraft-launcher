import { For, Show, createEffect, createSignal } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import type { LogLine } from "../stores/logStore";
import { logStore } from "../stores/logStore";
import { gameLogsApi } from "../api/launcherApi";
import { useInstance } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { Badge, Button, Switch } from "../fabrickit";

function levelClass(level: string): string {
  const normalized = level.toUpperCase();
  if (normalized.includes("ERROR") || normalized.includes("FATAL")) return "is-error";
  if (normalized.includes("WARN")) return "is-warn";
  if (normalized.includes("DEBUG") || normalized.includes("TRACE")) return "is-debug";
  return "";
}

export function LogViewer(props: { instanceId: string }) {
  const lines = logStore((s) => s.lines[props.instanceId]);
  const instance = useInstance(() => props.instanceId);
  let scrollRef: HTMLDivElement | undefined;
  const [autoScroll, setAutoScroll] = createSignal(true);
  const [fileLog, setFileLog] = createSignal<{ name: string; text: string } | null>(null);

  createEffect(() => {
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

  const loadLatest = async (): Promise<void> => {
    try {
      const text = await gameLogsApi.latestText(props.instanceId);
      setFileLog({ name: "latest.log", text });
      setAutoScroll(true);
    } catch {
      toast.error("无法读取 latest.log（可能尚未启动过游戏）");
    }
  };

  const shown = (): string[] => {
    if (fileLog()) return fileLog()!.text.split(/\r?\n/).filter((l) => l.length > 0);
    return (lines() ?? []).map((line: LogLine) => line.message);
  };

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
          <Button size="sm" variant="ghost" icon={<AppIcon name="article" size={14} />} onClick={() => void loadLatest()}>读取 latest.log</Button>
          <Button size="sm" variant="ghost" icon={<AppIcon name="folder_open" size={14} />} onClick={() => { void window.launcher?.revealItem(`${instance.data?.gameDir ?? ""}/logs`); }}>打开日志目录</Button>
          <Button size="sm" variant="ghost" icon={<AppIcon name="content_copy" size={14} />} disabled={(lines()?.length ?? 0) === 0} onClick={() => void copyAll()}>复制全部</Button>
          <Button size="sm" variant="ghost" icon={<AppIcon name="delete_sweep" size={14} />} disabled={(lines()?.length ?? 0) === 0} onClick={() => logStore.getState().clear(props.instanceId)}>清空</Button>
        </div>
      </header>

      <div class="log-console" ref={scrollRef} onScroll={onScroll} role="log" aria-label="游戏日志" tabIndex={0}>
        <Show
          when={shown().length > 0}
          fallback={
            <div class="log-console__empty">
              <AppIcon name="terminal" size={22} />
              <span>暂无日志。启动游戏后，实时输出会显示在这里。</span>
            </div>
          }
        >
          <For each={shown()}>
            {(message, index) => {
              const level = fileLog() ? "" : levelClass((lines() ?? [])[index()]?.level ?? "");
              return (
                <div class="log-line" data-level={level.replace("is-", "") || "info"}>
                  <span class="log-line__gutter" aria-hidden="true" />
                  <span class="log-line__text">{message}</span>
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
    </section>
  );
}
