import { Show, createSignal, onCleanup, onMount } from "solid-js";

type Step = "boot" | "update" | "welcome" | "installing" | "done";

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  notes: string | null;
  downloadUrl: string | null;
  error: string | null;
}

const preview = {
  version: "1.0.0",
  defaultDir: "C:\\\\Users\\\\you\\\\AppData\\\\Local\\\\Programs\\\\flu",
  existing: false,
};

export function App() {
  const api = window.setup;
  const [step, setStep] = createSignal<Step>("boot");
  const [version, setVersion] = createSignal("1.0.0");
  const [dir, setDir] = createSignal(preview.defaultDir);
  const [desktopShortcut, setDesktopShortcut] = createSignal(true);
  const [update, setUpdate] = createSignal<UpdateInfo | null>(null);
  const [ratio, setRatio] = createSignal(0);
  const [detail, setDetail] = createSignal("正在检查更新");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  onMount(() => {
    const stop = api?.onProgress((progress) => {
      setRatio(progress.ratio);
      setDetail(progress.detail);
    });
    if (stop) onCleanup(stop);

    void (async () => {
      const state = api ? await api.state() as typeof preview : preview;
      setVersion(state.version);
      setDir(state.defaultDir);
      setDetail("正在检查更新");
      const started = performance.now();
      const result = api
        ? await api.checkUpdate() as UpdateInfo
        : { currentVersion: state.version, latestVersion: state.version, updateAvailable: false, notes: null, downloadUrl: null, error: null };
      const wait = Math.max(0, 900 - (performance.now() - started));
      window.setTimeout(() => {
        setUpdate(result);
        if (result.updateAvailable && result.downloadUrl) setStep("update");
        else setStep("welcome");
      }, wait);
    })();
  });

  const browse = async (): Promise<void> => {
    const picked = await api?.pickFolder();
    if (picked) setDir(picked);
  };

  const install = async (): Promise<void> => {
    setError("");
    setStep("installing");
    setRatio(0.04);
    setDetail("正在准备安装");
    try {
      if (api) await api.install(dir(), desktopShortcut());
      else {
        for (const value of [0.2, 0.45, 0.72, 1]) {
          setRatio(value);
          await new Promise((resolve) => setTimeout(resolve, 280));
        }
      }
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "安装失败");
      setStep("welcome");
    }
  };

  const takeUpdate = async (): Promise<void> => {
    if (!api) return;
    setBusy(true);
    setError("");
    setStep("installing");
    setDetail("正在下载新版本");
    try {
      const file = await api.downloadUpdate();
      await api.installUpdate(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : "下载更新失败");
      setStep("update");
      setBusy(false);
    }
  };

  return (
    <div class="setup">
      <header class="setup__bar">
        <span>flu 安装程序</span>
        <div>
          <button type="button" aria-label="最小化" onClick={() => void api?.minimize()}>–</button>
          <button type="button" aria-label="关闭" onClick={() => void api?.close()}>×</button>
        </div>
      </header>
      <div class="setup__body">
        <aside class="setup__brand">
          <div class="setup__mark" aria-hidden="true">
            <span class="setup__ring" />
            <span class="setup__ring setup__ring--late" />
            <strong>f</strong>
          </div>
          <h1>flu</h1>
          <p>Minecraft 启动器</p>
          <small>版本 {version()}</small>
        </aside>
        <main class="setup__panel">
          <Show when={step() === "boot"}>
            <section class="setup__stage" data-step="boot">
              <h2>正在准备</h2>
              <p>检查是否有更新的安装程序。</p>
              <div class="setup__pulse" />
            </section>
          </Show>
          <Show when={step() === "update"}>
            <section class="setup__stage" data-step="update">
              <h2>发现新版本 v{update()?.latestVersion}</h2>
              <p>当前安装程序是 v{version()}。可以先下载新版本，再继续安装。</p>
              <Show when={update()?.notes}><pre>{update()?.notes}</pre></Show>
              <Show when={error()}><p class="setup__error">{error()}</p></Show>
              <div class="setup__actions">
                <button type="button" class="ghost" onClick={() => setStep("welcome")}>继续安装此版本</button>
                <button type="button" class="primary" disabled={busy()} onClick={() => void takeUpdate()}>下载并安装新版本</button>
              </div>
            </section>
          </Show>
          <Show when={step() === "welcome"}>
            <section class="setup__stage" data-step="welcome">
              <h2>安装到这台电脑</h2>
              <p>安装过程只写入你选择的目录，并创建开始菜单快捷方式。</p>
              <label class="setup__path">
                <span>安装位置</span>
                <div>
                  <input value={dir()} onInput={(event) => setDir(event.currentTarget.value)} />
                  <button type="button" class="ghost" onClick={() => void browse()}>浏览</button>
                </div>
              </label>
              <label class="setup__check">
                <input type="checkbox" checked={desktopShortcut()} onChange={(event) => setDesktopShortcut(event.currentTarget.checked)} />
                创建桌面快捷方式
              </label>
              <Show when={update()?.error}><p class="setup__hint">这次没能检查更新：{update()?.error}。仍可继续安装。</p></Show>
              <Show when={error()}><p class="setup__error">{error()}</p></Show>
              <div class="setup__actions">
                <button type="button" class="primary" onClick={() => void install()}>开始安装</button>
              </div>
            </section>
          </Show>
          <Show when={step() === "installing"}>
            <section class="setup__stage" data-step="installing">
              <h2>正在安装</h2>
              <p>{detail()}</p>
              <div class="setup__meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio() * 100)}>
                <span style={{ width: `${Math.max(6, Math.round(ratio() * 100))}%` }} />
              </div>
              <small>{Math.round(ratio() * 100)}%</small>
            </section>
          </Show>
          <Show when={step() === "done"}>
            <section class="setup__stage" data-step="done">
              <div class="setup__done" aria-hidden="true">✓</div>
              <h2>安装完成</h2>
              <p>flu 已经放到 {dir()}。</p>
              <div class="setup__actions">
                <button type="button" class="ghost" onClick={() => void api?.close()}>关闭</button>
                <button type="button" class="primary" onClick={() => void api?.launch()}>启动 flu</button>
              </div>
            </section>
          </Show>
        </main>
      </div>
    </div>
  );
}
