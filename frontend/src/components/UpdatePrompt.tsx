import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { Button } from "../fabrickit";
import { APP_VERSION } from "../theme/tokens";

interface UpdateInfo {
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseNotes: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  error: string | null;
}

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** Desktop-only prompt: checks shortly after launch, then offers download and install. */
export function UpdatePrompt() {
  const desktop = typeof window !== "undefined" ? window.launcher : undefined;
  const [info, setInfo] = createSignal<UpdateInfo | null>(null);
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [progress, setProgress] = createSignal("");
  const [error, setError] = createSignal("");

  onMount(() => {
    if (!desktop?.checkUpdate) return;
    const stop = desktop.onUpdateProgress?.((state) => {
      if (!state.total) {
        setProgress(`已下载 ${formatBytes(state.received)}`);
        return;
      }
      const pct = Math.min(100, Math.round((state.received / state.total) * 100));
      setProgress(`正在下载 ${pct}% · ${formatBytes(state.received)} / ${formatBytes(state.total)}`);
    });
    if (stop) onCleanup(stop);

    const timer = window.setTimeout(() => {
      void desktop.checkUpdate?.().then((result) => {
        if (result.updateAvailable && result.downloadUrl) {
          setInfo(result);
          setOpen(true);
        }
      }).catch(() => undefined);
    }, 1200);
    onCleanup(() => window.clearTimeout(timer));
  });

  const install = async (): Promise<void> => {
    const current = info();
    if (!current?.downloadUrl || !desktop?.downloadUpdate || !desktop.installUpdate) return;
    setBusy(true);
    setError("");
    try {
      const file = await desktop.downloadUpdate(current.downloadUrl, current.assetName);
      setProgress("正在打开安装程序");
      await desktop.installUpdate(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
      setBusy(false);
    }
  };

  return (
    <Show when={open() && info()}>
      {(current) => (
        <div class="update-banner" role="dialog" aria-labelledby="update-banner-title">
          <div class="update-banner__copy">
            <strong id="update-banner-title">发现新版本 v{current().latestVersion}</strong>
            <span>当前 v{APP_VERSION}。下载安装程序后会关闭启动器并开始更新。</span>
            <Show when={current().releaseNotes}>
              <p>{current().releaseNotes}</p>
            </Show>
            <Show when={progress()}><small>{progress()}</small></Show>
            <Show when={error()}><small class="update-banner__error">{error()}</small></Show>
          </div>
          <div class="update-banner__actions">
            <Button size="sm" variant="ghost" disabled={busy()} onClick={() => setOpen(false)}>稍后</Button>
            <Button size="sm" variant="primary" loading={busy()} onClick={() => void install()}>下载并安装</Button>
          </div>
        </div>
      )}
    </Show>
  );
}
