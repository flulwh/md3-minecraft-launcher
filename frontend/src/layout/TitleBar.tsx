import { For, createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import { useLocation } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { FluMark } from "../design-system/brand/FluMark";
import { Button, Dialog, Tip } from "../fabrickit";
import { TopNav } from "./TopNav";
import { uiStore } from "../stores/uiStore";
import { toastStore } from "../stores/toastStore";

const PAGE_LABEL: Array<[string, string]> = [
  ["/instances", "游戏"],
  ["/marketplace", "下载"],
  ["/downloads", "下载任务"],
  ["/multiplayer", "联机"],
  ["/studio", "工作室"],
  ["/accounts", "账户"],
  ["/settings", "设置"],
  ["/help", "帮助"],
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

export function timeAgo(at: number): string {
  const minutes = Math.floor(Math.max(0, Date.now() - at) / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

export function TitleBar(): JSX.Element {
  const location = useLocation();
  const ext = window.launcher;
  const [maximized, setMaximized] = createSignal(false);
  const [notificationsOpen, setNotificationsOpen] = createSignal(false);
  const notifications = toastStore((state) => state.history);
  const unread = toastStore((state) => state.unread);
  const page = () => PAGE_LABEL.find(([path]) => location.pathname.startsWith(path))?.[1] ?? "启动";
  const mode = uiStore((state) => state.mode);
  const setMode = uiStore((state) => state.setMode);
  const [systemDark, setSystemDark] = createSignal(
    typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches),
  );
  const dark = () => {
    const current = mode();
    if (current === "dark") return true;
    if (current === "light") return false;
    return systemDark();
  };

  onMount(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const syncSystemDark = (): void => { setSystemDark(Boolean(media?.matches)); };
    syncSystemDark();
    media?.addEventListener?.("change", syncSystemDark);
    onCleanup(() => media?.removeEventListener?.("change", syncSystemDark));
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
          <a href="#/" class="tb__crumb-link">启动</a>
          <span class="tb__crumb-sep">/</span>
          {page()}
        </span>
      </div>

      <div class="tb__center">
        <TopNav />
      </div>

      <div class="tb__actions">
        <Tip label="搜索或运行命令" side="bottom">
          <button
            type="button"
            class="tb__ghost"
            aria-label="打开命令面板"
            onClick={() => uiStore.getState().setPaletteOpen(true)}
          >
            <AppIcon name="search" size={15} />
          </button>
        </Tip>
        <Tip label="下载任务" side="bottom">
          <a class="tb__ghost" href="#/downloads" aria-label="下载任务">
            <AppIcon name="downloading" size={15} />
          </a>
        </Tip>
        <Tip label="账户" side="bottom">
          <a class="tb__ghost" href="#/accounts" aria-label="账户">
            <AppIcon name="account_circle" size={15} />
          </a>
        </Tip>
        <Tip label="帮助搜索" side="bottom">
          <a class="tb__ghost" href="#/help" aria-label="帮助搜索">
            <AppIcon name="help" size={15} />
          </a>
        </Tip>
        <Tip label="通知中心" side="bottom">
          <button
            type="button"
            class="tb__ghost tb__notify"
            aria-label={unread() > 0 ? `通知中心，${unread()} 条未读` : "通知中心"}
            onClick={() => {
              setNotificationsOpen(true);
              toastStore.getState().markAllRead();
            }}
          >
            <AppIcon name="bell" size={15} />
            <Show when={unread() > 0}>
              <span class="tb__notify-dot" aria-hidden="true">{unread() > 9 ? "9+" : unread()}</span>
            </Show>
          </button>
        </Tip>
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

      <Dialog
        open={notificationsOpen()}
        onClose={() => setNotificationsOpen(false)}
        title="通知中心"
        description="最近 40 条启动、下载与安装提醒；历史保存在本机。"
        icon={<AppIcon name="bell" size={20} />}
        size="md"
        actions={
          <>
            <Button variant="ghost" disabled={notifications().length === 0} onClick={() => toastStore.getState().clearHistory()}>
              清空历史
            </Button>
            <Button variant="primary" onClick={() => setNotificationsOpen(false)}>关闭</Button>
          </>
        }
      >
        <Show when={notifications().length > 0} fallback={<p class="tb-notify-empty">还没有通知。安装完成、下载失败或游戏崩溃时会出现在这里。</p>}>
          <For each={["error", "warning", "success", "info"] as const}>
            {(kind) => {
              const items = () => notifications().filter((item) => item.severity === kind);
              return (
                <Show when={items().length > 0}>
                  <p class="tb-notify-group">{kind === "error" ? "错误" : kind === "warning" ? "警告" : kind === "success" ? "完成" : "消息"}</p>
                  <ul class="tb-notify-list">
                    <For each={items()}>
                      {(item) => (
                        <li data-kind={item.severity}>
                          <span class="tb-notify-list__icon" aria-hidden="true">
                            <AppIcon name={item.severity === "success" ? "check_circle" : item.severity === "error" ? "error" : item.severity === "warning" ? "warning" : "info"} size={16} />
                          </span>
                          <div>
                            <p>{item.message}</p>
                            <span>{item.at ? timeAgo(item.at) : "刚刚"}</span>
                          </div>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              );
            }}
          </For>
        </Show>
      </Dialog>
    </header>
  );
}
