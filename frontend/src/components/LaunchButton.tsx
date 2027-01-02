import { createEffect, createSignal, onCleanup, Show, type JSX } from "solid-js";
import { usePageActive } from "../layout/pageActivity";
import { AppIcon } from "../design-system/AppIcon";
import { Button, cx, Menu, MenuItem, Spinner } from "../fabrickit";
import { launchStore } from "../stores/launchStore";
import { toast } from "../stores/toastStore";
import { openSelectedGameDir } from "../features/lazyFeatures";
import { forceStopSession, previewLaunch, startLaunch, stopElapsedMs, stopSession } from "../lib/actions";

export interface LaunchButtonProps {
  instanceId: string;
  size?: "small" | "medium" | "large";
  /** Hide the dropdown, e.g. when nested inside another menu. */
  compact?: boolean;
  moreIcon?: string;
  icon?: JSX.Element;
  clusterClass?: string;
  clusterRef?: (el: HTMLDivElement) => void;
  /** Extra menu content shown above the default actions. */
  extra?: (close: () => void) => JSX.Element;
}

const PHASE_LABEL: Record<string, string> = {
  checking: "检查运行环境…",
  preparing: "准备启动…",
  downloading: "补齐游戏文件…",
  launching: "等待游戏窗口…",
  running: "游戏运行中",
  stopping: "正在停止…",
};

const GRACEFUL_STOP_TIMEOUT_MS = 30_000;

/**
 * The primary action of the launcher. One button follows the whole launch
 * state machine and switches into a stop affordance without changing width.
 */
export function LaunchButton(props: LaunchButtonProps): JSX.Element {
  const phase = launchStore((state) => state.byInstance[props.instanceId]?.phase ?? "idle");
  const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);
  const [tick, setTick] = createSignal(0);

  const pageActive = usePageActive();

  createEffect(() => {
    if (phase() !== "stopping" || !pageActive()) return;
    setTick((value) => value + 1);
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    onCleanup(() => window.clearInterval(timer));
  });

  const busy = () => ["checking", "preparing", "downloading", "launching", "stopping"].includes(phase());
  const runningLike = () => ["running", "launching"].includes(phase());
  const crashed = () => phase() === "crashed";
  const remainSec = (): number => {
    tick();
    return phase() === "stopping"
      ? Math.max(0, Math.ceil((GRACEFUL_STOP_TIMEOUT_MS - stopElapsedMs(props.instanceId)) / 1000))
      : 0;
  };
  const size = () => (props.size === "small" ? "sm" : props.size === "large" ? "lg" : "md");

  return (
    <Show
      when={runningLike() || phase() === "stopping"}
      fallback={
        <div class={cx("launch-cluster", !crashed() && props.clusterClass)} ref={(el) => { if (!crashed()) props.clusterRef?.(el); }}>
          <Button
            variant={crashed() ? "danger" : "primary"}
            size={size()}
            class={cx("launch-btn", busy() && "is-busy")}
            disabled={busy()}
            loading={busy()}
            icon={!crashed() && props.icon ? props.icon : <AppIcon name={crashed() ? "build" : "play_arrow"} size={17} filled />}
            onClick={() => void startLaunch(props.instanceId)}
            aria-label={crashed() ? "修复并重新启动" : "启动游戏"}
          >
            {PHASE_LABEL[phase()] ?? (crashed() ? "重新启动" : "启动游戏")}
          </Button>
          <Show when={(!busy() || props.clusterClass) && !props.compact}>
            <button
              type="button"
              class="fk-icon-btn fk-icon-btn--sm launch-cluster__more"
              disabled={busy()}
              aria-label="更多启动操作"
              aria-haspopup="menu"
              aria-expanded={anchor() !== null}
              onClick={(event) => setAnchor(anchor() ? null : event.currentTarget)}
            >
              <AppIcon name={props.moreIcon ?? "more_vert"} size={17} />
            </button>
          </Show>
          <Menu open={anchor() !== null} anchor={anchor()} onClose={() => setAnchor(null)} align="start" label="启动操作" estimate={props.extra ? { width: 380, height: 300 } : undefined}>
            {props.extra?.(() => setAnchor(null))}
            <MenuItem
              icon={<AppIcon name="fact_check" size={16} />}
              onSelect={() => { setAnchor(null); void previewLaunch(props.instanceId); }}
              hint="不启动游戏"
            >
              仅预检运行环境
            </MenuItem>
            <MenuItem
              icon={<AppIcon name="folder_open" size={16} />}
              onSelect={() => {
                setAnchor(null);
                void openSelectedGameDir(props.instanceId).catch((err: unknown) => toast.error(err instanceof Error ? err.message : "无法打开游戏目录"));
              }}
            >
              打开游戏目录
            </MenuItem>
          </Menu>
        </div>
      }
    >
      <div class="launch-cluster" data-phase={phase()}>
        <Button
          variant="danger"
          class="launch-stop"
          size={size()}
          disabled={phase() === "stopping"}
          icon={<AppIcon name="stop" size={15} filled />}
          onClick={() => void stopSession(props.instanceId)}
        >
          {phase() === "stopping" ? `停止中 ${remainSec() > 0 ? `${remainSec()}s` : ""}` : "停止游戏"}
        </Button>
        <Show when={phase() === "stopping"}>
          <button
            type="button"
            class="fk-icon-btn fk-icon-btn--sm"
            aria-label="强制停止"
            title="强制停止"
            onClick={() => void forceStopSession(props.instanceId)}
          >
            <AppIcon name="power_settings_new" size={16} />
          </button>
        </Show>
        <Show when={phase() === "launching"}>
          <Spinner size={16} label="游戏正在启动" />
        </Show>
      </div>
    </Show>
  );
}
