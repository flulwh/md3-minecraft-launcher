import { Show, createSignal } from "solid-js";
import { installStore } from "../stores/installStore";
import { useInstall, useInstallControl, useInstance } from "../hooks/queries";
import { AppIcon } from "../design-system/AppIcon";
import { fmtBytes, fmtEta, fmtSpeed } from "../lib/format";
import { INSTALL_PHASE_LABEL, INSTALL_TERMINAL_PHASES } from "../lib/installPhase";
import type { InstallPhase } from "../api/types";
import { toast } from "../stores/toastStore";
import { Badge, Button, Confirm, ProgressBar, Spinner, type BadgeTone } from "../fabrickit";

const RUNNING_PHASES: InstallPhase[] = [
  "ANALYZING",
  "PLANNING",
  "PREPARING",
  "DOWNLOADING",
  "INSTALLING",
  "FINALIZING",
  "RETRYING",
  "CANCELLING",
];

// Phases where the cancel button should still be shown — including PAUSED, so
// the user can abandon a paused install without needing to resume first (#5).
const CANCELABLE_PHASES: InstallPhase[] = [...RUNNING_PHASES, "PAUSED"];

function phaseTone(phase: InstallPhase): BadgeTone {
  if (phase === "FAILED") return "danger";
  if (phase === "PAUSED" || phase === "RETRYING") return "warning";
  if (phase === "READY") return "success";
  if (phase === "CANCELLED") return "neutral";
  return "accent";
}

export function InstallProgressPanel(props: { instanceId: string }) {
  const snap = installStore((s) => s.active[props.instanceId]);
  const install = useInstall();
  const control = useInstallControl();
  const instance = useInstance(() => props.instanceId);
  const [confirmCancel, setConfirmCancel] = createSignal(false);

  return (
    <Show
      when={snap()}
      fallback={
        (() => {
          // No live session: derive the row from the persisted instance status instead of
          // always showing "尚未安装" — terminal installs are cleared from installStore,
          // so a READY instance must render as "已安装", not as uninstalled.
          const status = () => instance.data?.status;
          const installed = () => status() === "READY";
          const broken = () => status() === "BROKEN";
          const installing = () => status() === "INSTALLING" || status() === "UPDATING";
          const title = () =>
            installed()
              ? "实例已安装"
              : broken()
                ? "实例安装异常"
                : installing()
                  ? "正在安装中…"
                  : "实例尚未安装";
          const caption = () =>
            installed()
              ? "游戏主体、加载器与依赖已就绪，可直接启动。"
              : broken()
                ? instance.data?.lastError ?? "安装过程中出现问题，可重新安装修复。"
                : installing()
                  ? "后台正在下载并安装游戏文件，完成后即可启动。"
                  : "创建实例后会自动开始安装；若未开始，可点击下方按钮。";
          return (
            <div class="fk-card install-panel" data-state={installed() ? "ready" : broken() ? "broken" : installing() ? "busy" : "idle"}>
              <span class="install-panel__mark">
                <AppIcon name={installed() ? "check_circle" : broken() ? "error" : installing() ? "sync" : "download"} size={19} />
              </span>
              <div class="install-panel__text">
                <h3>{title()}</h3>
                <p>{caption()}</p>
              </div>
              <Show when={!installed() && !installing()}>
                <Button
                  variant="soft"
                  size="sm"
                  icon={<AppIcon name="rocket_launch" size={15} />}
                  loading={install.isPending}
                  disabled={install.isPending}
                  onClick={() =>
                    install.mutate(props.instanceId, {
                      onError: (err) => toast.error(err instanceof Error ? err.message : "启动安装失败"),
                    })
                  }
                >
                  {install.isPending ? "启动中…" : broken() ? "重新安装" : "开始安装"}
                </Button>
              </Show>
              <Show when={installing()}>
                <Badge size="sm" tone="accent" busy>安装中</Badge>
              </Show>
            </div>
          );
        })()
      }
    >
      {(snapshot) => {
        const running = () => RUNNING_PHASES.includes(snapshot().phase);
        // Determinate when bytes are meaningful: the DOWNLOADING phase, a paused
        // install, or the PREPARING phase once the loader build reports real sizes.
        const indeterminate = () =>
          !["DOWNLOADING", "PAUSED"].includes(snapshot().phase) &&
          !(snapshot().phase === "PREPARING" && snapshot().totalBytes > 0);

        return (
          <section class="fk-card install-panel install-panel--live" aria-label="安装进度">
            <header class="install-panel__head">
              <span class="install-panel__mark" data-tone={phaseTone(snapshot().phase)}>
                <Show when={running()} fallback={<AppIcon name={snapshot().phase === "FAILED" ? "error" : snapshot().phase === "READY" ? "check_circle" : "pause"} size={19} />}>
                  <Spinner size={18} />
                </Show>
              </span>
              <div class="install-panel__text">
                <div class="install-panel__title">
                  <h3>{INSTALL_PHASE_LABEL[snapshot().phase]}</h3>
                  <Badge size="sm" tone={phaseTone(snapshot().phase)} busy={running()}>{snapshot().phase === "DOWNLOADING" ? "下载中" : INSTALL_PHASE_LABEL[snapshot().phase]}</Badge>
                </div>
                <p>
                  {snapshot().message
                    ? snapshot().message
                    : snapshot().totalBytes > 0
                      ? `${snapshot().tasksDone}/${snapshot().tasksTotal} 项 · ${fmtBytes(snapshot().downloadedBytes)} / ${fmtBytes(snapshot().totalBytes)}`
                      : `${snapshot().tasksDone}/${snapshot().tasksTotal} 项 · 正在计算安装大小…`}
                </p>
              </div>
              <span class="install-panel__pct">{Math.round(snapshot().progressPct)}%</span>
            </header>
            <ProgressBar
              class="install-panel__bar"
              value={indeterminate() ? null : snapshot().progressPct}
              indeterminate={indeterminate()}
              tone={snapshot().phase === "FAILED" ? "danger" : snapshot().phase === "PAUSED" ? "warning" : "accent"}
              label="安装进度"
            />
            <div class="install-panel__meta">
              <span>{fmtBytes(snapshot().downloadedBytes)}{snapshot().totalBytes > 0 ? ` / ${fmtBytes(snapshot().totalBytes)}` : ""}</span>
              <Show when={snapshot().speedBps > 0}><span>{fmtSpeed(snapshot().speedBps)}</span></Show>
              <Show when={snapshot().etaSec !== null}><span>剩余 {fmtEta(snapshot().etaSec!)}</span></Show>
              <span class="install-panel__spacer" />
              <Show when={snapshot().phase === "PAUSED"}>
                <Button size="sm" variant="soft" icon={<AppIcon name="play_arrow" size={14} />} disabled={control.isPending} onClick={() => control.mutate({ id: props.instanceId, action: "resume" })}>继续</Button>
              </Show>
              <Show when={snapshot().phase === "DOWNLOADING"}>
                <Button size="sm" variant="ghost" icon={<AppIcon name="pause" size={14} />} disabled={control.isPending} onClick={() => control.mutate({ id: props.instanceId, action: "pause" })}>暂停</Button>
              </Show>
              <Show when={CANCELABLE_PHASES.includes(snapshot().phase) && !INSTALL_TERMINAL_PHASES.includes(snapshot().phase)}>
                <Button size="sm" variant="ghost" class="danger-text" icon={<AppIcon name="close" size={14} />} disabled={control.isPending} onClick={() => setConfirmCancel(true)}>取消</Button>
              </Show>
            </div>
            <Show when={snapshot().phase === "FAILED"}>
              <p class="install-panel__error">{snapshot().error ?? "安装失败"}</p>
            </Show>

            <Confirm
              open={confirmCancel()}
              onClose={() => setConfirmCancel(false)}
              title="确定取消安装吗？"
              danger
              confirmText="取消安装"
              cancelText="继续安装"
              loading={control.isPending}
              message={
                <>
                  已下载的 <b>{fmtBytes(snapshot().downloadedBytes)}</b> 文件会保留在全局缓存中，下次安装可继续复用，不会被删除。
                </>
              }
              onConfirm={() => {
                setConfirmCancel(false);
                control.mutate({ id: props.instanceId, action: "cancel" });
              }}
            />
          </section>
        );
      }}
    </Show>
  );
}
