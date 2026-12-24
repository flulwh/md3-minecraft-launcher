import { createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import { useLocation } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { FluMark } from "../design-system/brand/FluMark";
import { Kbd, Tip } from "../fabrickit";
import { uiStore } from "../stores/uiStore";

const PAGE_LABEL: Array<[string, string]> = [
  ["/instances", "实例"],
  ["/marketplace", "市场"],
  ["/downloads", "下载"],
  ["/accounts", "账户"],
  ["/settings", "设置"],
];

function WindowButton(props: { icon: string; label: string; danger?: boolean; onClick: () => void }): JSX.Element {
  return (
    <Tip label={props.label} side="bottom">
      <button
        type="button"
        class="tb-window-btn"
        data-danger={props.danger ? "" : undefined}
        aria-label={props.label}
        onClick={() => props.onClick()}
      >
        <AppIcon name={props.icon} size={15} />
      </button>
    </Tip>
  );
}

export function TitleBar(): JSX.Element {
  const location = useLocation();
  const ext = window.launcher;
  const [maximized, setMaximized] = createSignal(false);
  const page = () => PAGE_LABEL.find(([path]) => location.pathname.startsWith(path))?.[1] ?? "启动";
  const mode = uiStore((state) => state.mode);
  const setMode = uiStore((state) => state.setMode);
  const dark = () =>
    document.documentElement.dataset.theme === "dark";

  onMount(() => {
    if (!ext) return;
    let disposed = false;
    void ext.isMaximized().then((value) => { if (!disposed) setMaximized(value); });
    const off = ext.onMaximizedChange((value) => setMaximized(value));
    onCleanup(() => { disposed = true; off(); });
  });

  const toggleTheme = (): void => {
    setMode(dark() ? "light" : "dark");
  };

  return (
    <header class="tb" style={{ "-webkit-app-region": ext ? "drag" : "none" }}>
      <div class="tb__brand">
        <FluMark size={22} />
        <span class="tb__wordmark">flu<span>.</span></span>
        <span class="tb__crumb">
          <span class="tb__crumb-sep">/</span>
          {page()}
        </span>
      </div>

      <div class="tb__center">
        <button
          type="button"
          class="tb__command"
          aria-label="打开命令面板"
          onClick={() => uiStore.getState().setPaletteOpen(true)}
        >
          <AppIcon name="search" size={14} />
          <span>搜索或运行命令</span>
          <Kbd>Ctrl K</Kbd>
        </button>
      </div>

      <div class="tb__actions">
        <Show when={mode() === "system"}>
          <span class="tb__mode-note">跟随系统</span>
        </Show>
        <Tip label={dark() ? "切换到浅色" : "切换到深色"} side="bottom">
          <button type="button" class="tb__ghost" aria-label={dark() ? "切换到浅色" : "切换到深色"} onClick={toggleTheme}>
            <AppIcon name={dark() ? "light_mode" : "dark_mode"} size={15} />
          </button>
        </Tip>
        <Show when={!ext}>
          <span class="tb__preview" title="当前在浏览器中预览，Electron 窗口控制不可用">Web</span>
        </Show>
        <Show when={ext}>
          <div class="tb__window" style={{ "-webkit-app-region": "no-drag" }}>
            <WindowButton icon="remove" label="最小化" onClick={() => void ext!.minimize()} />
            <WindowButton
              icon={maximized() ? "filter_none" : "crop_square"}
              label={maximized() ? "还原" : "最大化"}
              onClick={() => void ext!.maximizeToggle()}
            />
            <WindowButton icon="close" label="关闭" danger onClick={() => void ext!.close()} />
          </div>
        </Show>
      </div>
    </header>
  );
}
