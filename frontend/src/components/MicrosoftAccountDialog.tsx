import { Show, createSignal, onCleanup } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { accountsApi } from "../api/accountsApi";
import type { MicrosoftDeviceStart, PublicAccount } from "../api/types";
import { Button, Dialog, Skeleton, Spinner } from "../fabrickit";
import { toast } from "../stores/toastStore";
import { useQueryClient } from "@tanstack/solid-query";
import { qk } from "../hooks/queries";

function isAccount(value: PublicAccount | { pending: true }): value is PublicAccount {
  return "id" in value;
}

export function MicrosoftAccountDialog(props: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [start, setStart] = createSignal<MicrosoftDeviceStart | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [waiting, setWaiting] = createSignal(false);
  let timer: number | undefined;

  const stop = (): void => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    setWaiting(false);
  };

  onCleanup(stop);

  const openLogin = (): void => {
    const uri = start()?.verificationUri;
    if (!uri) return;
    if (window.launcher?.openExternal) void window.launcher.openExternal(uri);
    else window.open(uri, "_blank", "noopener");
  };

  const copyCode = async (): Promise<void> => {
    const code = start()?.userCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success("设备代码已复制");
    } catch {
      toast.error("复制失败，请手动选中代码");
    }
  };

  const poll = async (deviceCode: string, intervalMs: number, deadline: number): Promise<void> => {
    if (Date.now() > deadline) {
      stop();
      toast.error("微软登录已超时，请重新开始");
      return;
    }
    try {
      const result = await accountsApi.pollMicrosoft(deviceCode);
      if (isAccount(result)) {
        stop();
        await qc.invalidateQueries({ queryKey: qk.accounts });
        toast.success(`已登录微软账户 ${result.username}`);
        props.onClose();
        return;
      }
    } catch (err) {
      stop();
      toast.error(err instanceof Error ? err.message : "微软登录失败");
      return;
    }
    timer = window.setTimeout(() => void poll(deviceCode, intervalMs, deadline), intervalMs);
  };

  const begin = async (): Promise<void> => {
    setBusy(true);
    stop();
    try {
      const next = await accountsApi.startMicrosoft();
      setStart(next);
      setWaiting(true);
      openLogin();
      void poll(next.deviceCode, Math.max(next.interval, 5) * 1000, Date.now() + next.expiresIn * 1000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "无法开始微软登录");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={props.open}
      onClose={() => { stop(); props.onClose(); }}
      size="sm"
      class="account-dialog"
      icon={<AppIcon name="login" size={19} />}
      title="登录微软正版"
      description="使用设备代码登录。可在设置里填写自己的 Azure Client ID；留空则使用启动器默认应用。"
      busy={busy()}
      actions={
        <>
          <Button variant="ghost" onClick={() => { stop(); props.onClose(); }}>取消</Button>
          <Button variant="primary" loading={busy()} onClick={() => void begin()}>
            {waiting() ? "重新获取代码" : "开始登录"}
          </Button>
        </>
      }
    >
      <Show
        when={!busy()}
        fallback={
          <div class="microsoft-login" aria-busy="true" aria-label="正在获取设备代码">
            <Skeleton width="70%" height={12} radius="var(--c-r-xs)" />
            <Skeleton width="100%" height={44} radius="var(--c-r-sm)" />
            <Skeleton width={180} height={24} radius="var(--c-r-sm)" />
          </div>
        }
      >
        <Show
          when={start()}
          fallback={
            <p class="login-note">
              <AppIcon name="lock" size={13} />
              <span>登录后会读取 Minecraft Java 档案，并保存刷新令牌以便下次启动。</span>
            </p>
          }
        >
          {(session) => (
            <div class="microsoft-login">
              <p>在浏览器打开验证页，并输入下面的代码：</p>
              <strong class="microsoft-login__code" data-stale={props.open && !waiting() || undefined}>{session().userCode}</strong>
              <div class="microsoft-login__actions">
                <Button size="sm" variant="soft" icon={<AppIcon name="content_copy" size={14} />} onClick={() => void copyCode()}>
                  复制代码
                </Button>
                <Button size="sm" variant="soft" icon={<AppIcon name="open_in_new" size={14} />} onClick={openLogin}>
                  打开验证页
                </Button>
              </div>
              <Show when={waiting() || !props.open} fallback={<p class="microsoft-login__wait">代码已失效，请重新开始登录。</p>}>
                <p class="microsoft-login__wait" role="status"><Spinner size={12} />正在等待微软确认…</p>
              </Show>
            </div>
          )}
        </Show>
      </Show>
    </Dialog>
  );
}
