import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { CircularProgress } from "../ui";
import { Dialog } from "../ui";
import { DialogActions } from "../ui";
import { DialogContent } from "../ui";
import { DialogContentText } from "../ui";
import { DialogTitle } from "../ui";
import { LinearProgress } from "../ui";
import { Typography } from "../ui";
import { Show, createSignal } from "solid-js";
import { installStore } from "../stores/installStore";
import { useInstall, useInstallControl, useInstance } from "../hooks/queries";
import { AppIcon } from "../design-system/AppIcon";
import { fmtBytes, fmtEta, fmtSpeed } from "../lib/format";
import { INSTALL_PHASE_LABEL, INSTALL_TERMINAL_PHASES } from "../lib/installPhase";
import type { InstallPhase } from "../api/types";
import { toast } from "../stores/toastStore";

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
const CANCELABLE_PHASES: InstallPhase[] = [
  ...RUNNING_PHASES,
  "PAUSED",
];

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
        <>
          {(() => {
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
              <Card sx={{ p: 2.5, display: "flex", alignItems: "center", gap: 1.5 }}>
                <Box
                  sx={{
                    display: "inline-flex",
                    color: installed() ? "success.main" : broken() ? "error.main" : "inherit",
                  }}
                >
                  <AppIcon
                    name={installed() ? "check_circle" : broken() ? "error" : installing() ? "sync" : "download"}
                    size={22}
                  />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {title()}
                  </Typography>
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {caption()}
                  </Typography>
                </Box>
                <Show when={!installed() && !installing()}>
                  <Button
                    variant="contained"
                    startIcon={<AppIcon name="rocket_launch" size={16} />}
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
              </Card>
            );
          })()}
        </>
      }
    >
      {(s) => {
        const running = () => RUNNING_PHASES.includes(s().phase);
        // Determinate when bytes are meaningful: the DOWNLOADING phase, a paused
        // install, or the PREPARING phase once the loader build reports real sizes.
        const indeterminate = () =>
          !["DOWNLOADING", "PAUSED"].includes(s().phase) &&
          !(s().phase === "PREPARING" && s().totalBytes > 0);

        return (
          <Card sx={{ p: 2.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1.5 }}>
              <Show
                when={!running()}
                fallback={<CircularProgress size={22} thickness={4} />}
              >
                <AppIcon name={s().phase === "FAILED" ? "error" : s().phase === "READY" ? "check_circle" : "pause_circle"} size={22} />
              </Show>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {INSTALL_PHASE_LABEL[s().phase]}
                </Typography>
                <Show
                  when={s().message}
                  fallback={
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      {s().totalBytes > 0
                        ? `${s().tasksDone}/${s().tasksTotal} 项 · ${fmtBytes(s().downloadedBytes)} / ${fmtBytes(s().totalBytes)}`
                        : `${s().tasksDone}/${s().tasksTotal} 项 · 正在计算安装大小…`}
                      {s().speedBps > 0 ? ` · ${fmtSpeed(s().speedBps)}` : ""}
                      {s().etaSec !== null ? ` · 剩余 ${fmtEta(s().etaSec!)}` : ""}
                    </Typography>
                  }
                >
                  <Typography variant="caption" sx={{ color: "text.secondary" }}>
                    {s().message}
                    {s().totalBytes > 0
                      ? ` · ${fmtBytes(s().downloadedBytes)} / ${fmtBytes(s().totalBytes)}${s().speedBps > 0 ? ` · ${fmtSpeed(s().speedBps)}` : ""}`
                      : ""}
                  </Typography>
                </Show>
              </Box>
            </Box>

            <LinearProgress
              variant={indeterminate() ? "indeterminate" : "determinate"}
              value={indeterminate() ? undefined : s().progressPct}
              sx={{ mb: 2 }}
            />

            <Show when={s().phase === "FAILED"}>
              <Box sx={{ mb: 2, p: 1.5, borderRadius: 2, bgcolor: "error.container", color: "error.onContainer" }}>
                <Typography variant="caption" sx={{ wordBreak: "break-all" }}>
                  {s().error ?? "安装失败"}
                </Typography>
              </Box>
            </Show>

            <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
              <Show when={s().phase === "PAUSED"}>
                <Button
                  size="small"
                  disabled={control.isPending}
                  startIcon={<AppIcon name="play_arrow" size={16} />}
                  onClick={() => control.mutate({ id: props.instanceId, action: "resume" })}
                >
                  继续
                </Button>
              </Show>
              <Show when={s().phase === "DOWNLOADING"}>
                <Button
                  size="small"
                  disabled={control.isPending}
                  startIcon={<AppIcon name="pause" size={16} />}
                  onClick={() => control.mutate({ id: props.instanceId, action: "pause" })}
                >
                  暂停
                </Button>
              </Show>
              <Show when={CANCELABLE_PHASES.includes(s().phase) && !INSTALL_TERMINAL_PHASES.includes(s().phase)}>
                <Button size="small" color="error" disabled={control.isPending} startIcon={<AppIcon name="close" size={16} />} onClick={() => setConfirmCancel(true)}>
                  取消
                </Button>
              </Show>
            </Box>

            <Dialog open={confirmCancel()} onClose={() => setConfirmCancel(false)} maxWidth="xs" fullWidth>
              <DialogTitle>确定取消安装吗？</DialogTitle>
              <DialogContent>
                <DialogContentText>
                  已下载的 <b>{fmtBytes(s().downloadedBytes)}</b> 文件会保留在全局缓存中，下次安装可继续复用，不会被删除。
                </DialogContentText>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setConfirmCancel(false)}>继续安装</Button>
                <Button
                  color="error"
                  autofocus
                  disabled={control.isPending}
                  onClick={() => {
                    setConfirmCancel(false);
                    control.mutate({ id: props.instanceId, action: "cancel" });
                  }}
                >
                  取消安装
                </Button>
              </DialogActions>
            </Dialog>
          </Card>
        );
      }}
    </Show>
  );
}
