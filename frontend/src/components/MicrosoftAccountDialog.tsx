import { Show, createSignal, onCleanup } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { accountsApi } from "../api/accountsApi";
import type { MicrosoftDeviceStart, PublicAccount } from "../api/types";
import { Button, Dialog } from "../fabrickit";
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
      <Show when={start()} fallback={<p class="import-note">登录后会读取 Minecraft Java 档案，并保存刷新令牌以便下次启动。</p>}>
        {(session) => (
          <div class="microsoft-login">
            <p>在浏览器打开验证页，并输入下面的代码：</p>
            <strong class="microsoft-login__code">{session().userCode}</strong>
            <Button size="sm" variant="soft" icon={<AppIcon name="open_in_new" size={14} />} onClick={openLogin}>
              打开验证页
            </Button>
            <Show when={waiting()}>
              <p class="import-note">正在等待微软确认…</p>
            </Show>
          </div>
        )}
      </Show>
    </Dialog>
  );
}
