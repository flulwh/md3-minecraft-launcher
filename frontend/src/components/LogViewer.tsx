import { Box } from "../ui";
import { Button } from "../ui";
import { Switch } from "../ui";
import { For, Show, createEffect, createSignal } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import type { LogLine } from "../stores/logStore";
import { logStore } from "../stores/logStore";
import { MONO_STACK } from "../theme/tokens";

function levelColor(level: string): string {
  const l = level.toUpperCase();
  if (l.includes("ERROR") || l.includes("FATAL")) return "error.main";
  if (l.includes("WARN")) return "warning.main";
  return "text.secondary";
}

export function LogViewer(props: { instanceId: string }) {
  const lines = logStore((s) => s.lines[props.instanceId]);
  let scrollRef: HTMLDivElement | undefined;
  const [autoScroll, setAutoScroll] = createSignal(true);

  createEffect(() => {
    void lines();
    if (autoScroll() && scrollRef) {
      scrollRef.scrollTop = scrollRef.scrollHeight;
    }
  });

  const onScroll = (): void => {
    const el = scrollRef;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    setAutoScroll(nearBottom);
  };

  const copyAll = async (): Promise<void> => {
    const text = (lines() ?? []).map((l: LogLine) => l.message).join("\n");
    await window.launcher?.writeText(text);
  };

  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <Button size="small" startIcon={<AppIcon name="content_copy" size={16} />} onClick={() => void copyAll()}>
          复制全部
        </Button>
        <Button
          size="small"
          startIcon={<AppIcon name="delete_sweep" size={16} />}
          onClick={() => logStore.getState().clear(props.instanceId)}
        >
          清空
        </Button>
        <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 0.5 }}>
          <Box component="span" sx={{ typography: "caption", color: "text.secondary" }}>
            自动滚动
          </Box>
          <Switch
            size="small"
            checked={autoScroll()}
            onChange={(_e: Event, checked: boolean) => setAutoScroll(checked)}
            inputProps={{ "aria-label": "自动滚动到最新日志" }}
          />
        </Box>
      </Box>

      <Box
        ref={scrollRef}
        onScroll={onScroll}
        role="log"
        aria-label="游戏日志"
        tabIndex={0}
        sx={{
          height: 420,
          overflowY: "auto",
          bgcolor: "surfaceContainerLowest",
          border: 1,
          borderColor: "divider",
          borderRadius: 2,
          p: 1.5,
          fontFamily: MONO_STACK,
          fontSize: 12.5,
          lineHeight: 1.55,
        }}
      >
        <Show
          when={(lines() ?? []).length > 0}
          fallback={
            <Box sx={{ color: "text.disabled", py: 6, textAlign: "center" }}>
              暂无日志。启动游戏后，实时输出将显示在这里。
            </Box>
          }
        >
          <For each={lines() ?? []}>
            {(l) => (
              <Box sx={{ whiteSpace: "pre-wrap", wordBreak: "break-all", color: levelColor(l.level) }}>
                {l.message}
              </Box>
            )}
          </For>
        </Show>
      </Box>

      <Box sx={{ mt: 0.75, typography: "caption", color: "text.secondary" }}>
        此视图记录本次打开期间收到的实时输出；完整历史日志位于游戏目录下的 launcher-output.log。
      </Box>
    </Box>
  );
}
