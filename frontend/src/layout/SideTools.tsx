import { NAV_NAMES } from "../lib/navNames";
import { For, createMemo, createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Avatar, Button, Dialog } from "../fabrickit";
import { LaunchButton } from "../components/LaunchButton";
import { LazyOfficialPageGroups, openSelectedGameDir } from "../features/lazyFeatures";
import { useAccounts } from "../hooks/queries";
import { warm } from "../lib/deferred";
import { downloadStore } from "../stores/downloadStore";
import { marketStore } from "../stores/marketStore";
import { uiStore } from "../stores/uiStore";
import { toast, toastStore } from "../stores/toastStore";
import { LazyAccountProfilePanel } from "./deferredUi";
import { Glyph, loaderLine, Popover, useCurrentInstance, usePopover } from "./duskUi";

function accountKind(type: string | undefined): string {
  if (type === "yggdrasil") return "LittleSkin";
  if (type === "microsoft") return "微软账户";
  if (type === "offline") return "离线账户";
  return "尚未登录";
}

const PAGES = [
  { to: "/versions", label: NAV_NAMES.versions, hint: "正式版、快照与加载器", icon: "download" },
  { to: "/downloads", label: NAV_NAMES.downloads, hint: "下载与安装进度", icon: "downloading" },
  { to: "/multiplayer", label: NAV_NAMES.multiplayer, hint: "陶瓦联机与服务器", icon: "public" },
  { to: "/studio", label: NAV_NAMES.studio, hint: "集合与游玩统计", icon: "space_dashboard" },
  { to: "/studio?tab=tools", label: NAV_NAMES.tools, hint: "崩溃分析与实用工具", icon: "toolbox" },
  { to: "/settings?tab=utilities", label: NAV_NAMES.utilities, hint: "换算、哈希与目录", icon: "tune" },
  { to: "/accounts", label: NAV_NAMES.accounts, hint: "微软、LittleSkin 与离线", icon: "account_circle" },
  { to: "/help", label: NAV_NAMES.help, hint: "安装、导入与排查", icon: "help" },
] as const;

const CATEGORIES = [
  { type: "mod", label: "Mod" },
  { type: "modpack", label: "整合包" },
  { type: "resourcepack", label: "资源包" },
  { type: "shader", label: "光影" },
  { type: "world", label: "存档" },
  { type: "datapack", label: "数据包" },
  { type: "chinese", label: "汉化" },
  { type: "favorites", label: "收藏夹" },
] as const;

function savedServers(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem("flu.servers.v1") ?? "[]") as Array<{ host?: string; port?: number; explicitPort?: boolean }>;
    if (!Array.isArray(list)) return [];
    return list.filter((item) => typeof item?.host === "string").map((item) => (item.explicitPort || (item.port && item.port !== 25565) ? `${item.host}:${item.port}` : item.host!));
  } catch {
    return [];
  }
}

const looksLikeServer = (q: string): boolean => /^[\w-]+(\.[\w-]+)+(:\d{1,5})?$/.test(q) && /[a-z]/i.test(q) || /^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/.test(q);

function marketSearch(q: string, type?: string): string {
  const params = new URLSearchParams({ q });
  if (type) params.set("type", type);
  if (marketStore().provider === "curseforge") params.set("provider", "curseforge");
  return `/marketplace/search?${params}`;
}

function GlobalSearch(props: { onDone: () => void }): JSX.Element {
  const navigate = useNavigate();
  const { instances } = useCurrentInstance();
  const [query, setQuery] = createSignal("");
  const [open, setOpen] = createSignal(false);
  let input: HTMLInputElement | undefined;
  let host!: HTMLDivElement;

  const results = createMemo(() => {
    const q = query().trim();
    if (!q || !open()) return [];
    const needle = q.toLowerCase();
    const servers = savedServers().filter((server) => server.toLowerCase().includes(needle)).slice(0, 3);
    const serverRows = servers.map((server) => ({ icon: "public", label: server, hint: "已保存的服务器", to: `/multiplayer?server=${encodeURIComponent(server)}` }));
    const serverLookup = { icon: "public", label: looksLikeServer(q) ? `查看服务器 ${q}` : "前往联机页查找服务器", hint: "服务器", to: `/multiplayer?server=${encodeURIComponent(q)}` };
    const local = (instances.data ?? [])
      .filter((item) => `${item.name} ${item.minecraftVersion}`.toLowerCase().includes(needle))
      .slice(0, 3)
      .map((item) => ({ icon: "widgets", label: item.name, hint: `本地实例 · ${item.minecraftVersion}`, to: `/instances/${item.id}` }));
    const market = [
      { icon: "search", label: `在市场搜索「${q}」`, hint: "全部", to: marketSearch(q) },
      { icon: "package_2", label: `搜索整合包「${q}」`, hint: "整合包", to: marketSearch(q, "modpack") },
      { icon: "extension", label: `搜索模组「${q}」`, hint: "模组", to: marketSearch(q, "mod") },
    ];
    if (looksLikeServer(q)) return [...serverRows, ...(servers.includes(q) ? [] : [serverLookup]), ...local, ...market];
    return [...market.slice(0, 1), ...local, ...serverRows, ...market.slice(1), serverLookup];
  });

  const go = (to: string): void => {
    setOpen(false);
    setQuery("");
    props.onDone();
    navigate(to);
  };

  return (
    <div
      class="dusk-search"
      role="search"
      ref={host}
    >
      <label class="lq lq-search dusk-search__field">
        <AppIcon name="search" size={16} />
        <input
          type="search"
          placeholder="搜索整合包、模组或服务器…"
          aria-label="搜索整合包、模组或服务器"
          aria-expanded={results().length > 0}
          autocomplete="off"
          spellcheck={false}
          value={query()}
          onInput={(event) => { setQuery(event.currentTarget.value); setOpen(true); }}
          ref={(el) => { input = el; queueMicrotask(() => el.focus()); }}
          onKeyDown={(event) => {
            if (event.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              const first = results()[0];
              if (first) go(first.to);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              event.stopPropagation();
              host.querySelector<HTMLElement>(".dusk-search__results button")?.focus();
            } 
          }}
        />
      </label>
      <div role="group" aria-label="搜索建议" class="dusk-search__results">
        <For each={results()}>
          {(row) => (
            <button type="button" class="dusk-pop__row" onMouseDown={(event) => event.preventDefault()} onClick={() => go(row.to)}>
              <AppIcon name={row.icon} size={16} />
              <span>{row.label}</span>
              <small>{row.hint}</small>
            </button>
          )}
        </For>
        <Show when={results().length === 0}><p class="dusk-search__hint">输入关键词，回车前往第一条结果。Ctrl + K 打开命令面板。</p></Show>
      </div>
    </div>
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

export function SideTools(props: { onShortcuts?: () => void }): JSX.Element {
  const navigate = useNavigate();
  const finder = usePopover();
  const [notificationsOpen, setNotificationsOpen] = createSignal(false);
  const [toolsOpen, setToolsOpen] = createSignal(false);
  const [anchor, setAnchor] = createSignal<HTMLButtonElement | null>(null);
  const menu = usePopover();
  const notifications = toastStore((state) => state.history);
  const unread = toastStore((state) => state.unread);
  const mode = uiStore((state) => state.mode);
  const { current } = useCurrentInstance();
  const accounts = useAccounts();
  const accountsLoading = () => accounts.isPending;
  const currentAccountId = uiStore((state) => state.currentAccountId);
  const overrides = downloadStore((state) => state.overrides);
  const activeDownloads = createMemo(() =>
    Object.values(overrides()).filter((task) => task.status === "downloading" || task.status === "pending").length,
  );
  const account = createMemo(() => {
    const list = accounts.data ?? [];
    const pinned = current()?.preferredAccountId;
    return list.find((item) => item.id === pinned)
      ?? list.find((item) => item.id === currentAccountId())
      ?? list.find((item) => item.type === "microsoft" || item.type === "yggdrasil")
      ?? list[0]
      ?? null;
  });
  const profile = createMemo(() => account()?.profiles.find((item) => item.isActive) ?? account()?.profiles[0]);
  const [systemDark, setSystemDark] = createSignal(Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches));
  const dark = () => (mode() === "system" ? systemDark() : mode() === "dark");

  onMount(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const syncSystemDark = (): void => { setSystemDark(Boolean(media?.matches)); };
    syncSystemDark();
    media?.addEventListener?.("change", syncSystemDark);
    onCleanup(() => media?.removeEventListener?.("change", syncSystemDark));
  });

  const act = (run: () => void) => () => { menu.close(); run(); };

  return (
    <div class="dusk-tools">
      <div class="dusk-tools__row">
        <div class="dusk-anchor">
          <button type="button" class="dusk-tools__icon" aria-label="搜索" title="搜索整合包、模组或服务器" aria-expanded={finder.open()} onClick={finder.toggle}>
            <AppIcon name="search" size={17} />
          </button>
          <Popover open={finder.open()} onClose={finder.close} label="搜索" class="dusk-search-pop">
            <GlobalSearch onDone={finder.close} />
          </Popover>
        </div>
        <div class="dusk-anchor">
          <button
            type="button"
            class="dusk-tools__icon"
            aria-label={activeDownloads() > 0 ? `更多功能，${activeDownloads()} 个下载进行中` : "更多功能"}
            title="更多功能"
            aria-haspopup="menu"
            aria-expanded={menu.open()}
            onClick={menu.toggle}
          >
            <AppIcon name="view_in_ar" size={18} />
            <Show when={activeDownloads() > 0}><span class="dusk-tools__dot" aria-hidden="true">{activeDownloads()}</span></Show>
          </button>
          <Popover open={menu.open()} onClose={menu.close} role="menu" label="更多功能" class="dusk-more">
            <Show when={current()}>
              {(instance) => (
                <div class="dusk-more__launch">
                  <span><strong>{instance().name}</strong><small>{instance().minecraftVersion} · {loaderLine(instance())}</small></span>
                  <LaunchButton instanceId={instance().id} size="small" compact />
                </div>
              )}
            </Show>
            <div class="dusk-more__grid">
              <For each={PAGES}>
                {(entry) => (
                  <A href={entry.to} role="menuitem" class="dusk-more__item" onClick={menu.close}>
                    <AppIcon name={entry.icon} size={18} />
                    <span><strong>{entry.label}</strong><small>{entry.to === "/downloads" && activeDownloads() > 0 ? `${activeDownloads()} 个下载进行中` : entry.hint}</small></span>
                  </A>
                )}
              </For>
            </div>
            <p class="dusk-pop__label">市场分类</p>
            <div class="dusk-more__chips">
              <For each={CATEGORIES}>
                {(entry) => <A href={`/marketplace?type=${entry.type}`} role="menuitem" onClick={menu.close}>{entry.label}</A>}
              </For>
            </div>
            <div class="dusk-more__foot">
              <button type="button" role="menuitem" onClick={act(() => uiStore.getState().setPaletteOpen(true))}><AppIcon name="search" size={15} />命令面板</button>
              <button type="button" role="menuitem" onClick={act(() => setToolsOpen(true))}><AppIcon name="tune" size={15} />启动工具</button>
              <button type="button" role="menuitem" onClick={act(() => uiStore.getState().setMode(dark() ? "light" : "dark"))}>
                <AppIcon name={dark() ? "light_mode" : "dark_mode"} size={15} />{dark() ? "切换到浅色" : "切换到深色"}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={act(() => {
                  if (!window.launcher?.openPath) {
                    toast.error("当前环境不能打开游戏目录");
                    return;
                  }
                  void openSelectedGameDir().catch((err: unknown) => toast.error(err instanceof Error ? err.message : "无法打开游戏目录"));
                })}
              >
                <AppIcon name="folder_open" size={15} />打开目录
              </button>
              <Show when={props.onShortcuts}>
                <button type="button" role="menuitem" onClick={act(() => props.onShortcuts?.())}><AppIcon name="code" size={15} />快捷键</button>
              </Show>
            </div>
          </Popover>
        </div>

        <button
          type="button"
          class="dusk-tools__icon"
          title="通知中心"
          aria-label={unread() > 0 ? `通知中心，${unread()} 条未读` : "通知中心"}
          onClick={() => {
            setNotificationsOpen(true);
            toastStore.getState().markAllRead();
          }}
        >
          <Glyph name="bell" />
          <Show when={unread() > 0}><span class="dusk-tools__dot" aria-hidden="true">{unread() > 9 ? "9+" : unread()}</span></Show>
        </button>

      </div>
        <button
          type="button"
          class="dusk-account"
          aria-haspopup="dialog"
          aria-expanded={anchor() !== null}
          aria-label={account() ? `当前账户 ${account()!.username}` : "选择账户"}
          onPointerEnter={() => warm(LazyAccountProfilePanel)}
          onFocus={() => warm(LazyAccountProfilePanel)}
          onClick={(event) => setAnchor(anchor() ? null : event.currentTarget)}
        >
          <Show when={!accountsLoading()} fallback={<><span class="dusk-account__pending" aria-hidden="true" /><span class="dusk-account__name"><strong>账户</strong><small>正在读取…</small></span></>}>
          <Avatar name={profile()?.name ?? account()?.username ?? "?"} src={profile()?.avatarUrl} size="sm" tone={account() ? "skin" : "neutral"} />
          <span class="dusk-account__name"><strong>{account()?.username ?? "添加账户"}</strong><small>{accountKind(account()?.type)}</small></span>
          </Show>
          <AppIcon name="expand_more" size={14} />
        </button>


      <LazyAccountProfilePanel
        when={anchor() !== null}
        open={anchor() !== null}
        anchor={anchor()}
        account={account()}
        accounts={accounts.data ?? []}
        onClose={() => setAnchor(null)}
        onSelect={(id) => {
          uiStore.getState().setCurrentAccount(id);
          setAnchor(null);
        }}
        onManage={() => {
          setAnchor(null);
          navigate("/accounts");
        }}
      />

      <Dialog open={toolsOpen()} onClose={() => setToolsOpen(false)} title="启动工具" icon={<AppIcon name="tune" size={20} />} size="lg">
        <LazyOfficialPageGroups when={toolsOpen()} page="home" />
      </Dialog>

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
    </div>
  );
}
