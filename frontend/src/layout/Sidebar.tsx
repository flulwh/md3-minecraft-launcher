import { createMemo, For, Show, type JSX } from "solid-js";
import { A, useLocation } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Avatar, Badge, Tip } from "../fabrickit";
import { useAccounts, useInstances } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";
import { downloadStore } from "../stores/downloadStore";
import { launchStore } from "../stores/launchStore";
import { uiStore } from "../stores/uiStore";

interface NavItem {
  to: string;
  icon: string;
  label: string;
  hint: string;
}

const NAV: NavItem[] = [
  { to: "/", icon: "space_dashboard", label: "启动", hint: "继续最近的游戏" },
  { to: "/instances", icon: "view_in_ar", label: "实例", hint: "版本、加载器与设置" },
  { to: "/marketplace", icon: "explore", label: "市场", hint: "Mod、资源包与光影" },
  { to: "/downloads", icon: "downloading", label: "下载", hint: "任务与文件状态" },
  { to: "/studio", icon: "auto_fix", label: "工作室", hint: "集合、统计与工具" },
  { to: "/accounts", icon: "account_circle", label: "账户", hint: "游戏身份与登录" },
];

function active(pathname: string, to: string): boolean {
  return to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
}

export function Sidebar(): JSX.Element {
  const location = useLocation();
  const expanded = uiStore((state) => state.sidebarExpanded);
  const toggle = uiStore((state) => state.toggleSidebar);
  const accounts = useAccounts();
  const instances = useInstances();
  const downloadOverrides = downloadStore((state) => state.overrides);
  const launchStates = launchStore((state) => state.byInstance);

  const account = createMemo(() => resolveAccount() ?? accounts.data?.[0] ?? null);
  const running = createMemo(() =>
    Object.values(launchStates()).filter((state) => ["running", "launching", "preparing"].includes(state.phase)).length,
  );
  const activeDownloads = createMemo(() =>
    Object.values(downloadOverrides()).filter((task) => task.status === "downloading").length,
  );
  const readyCount = createMemo(() => instances.data?.filter((instance) => instance.status === "READY").length ?? 0);

  const badgeFor = (to: string): number => {
    if (to === "/instances") return running();
    if (to === "/downloads") return activeDownloads();
    return 0;
  };

  return (
    <aside class="fk-sidebar" data-expanded={expanded() ? "" : undefined} aria-label="主导航">
      <div class="fk-sidebar__section-label">
        <span>工作区</span>
        <span class="fk-sidebar__count">{readyCount()} 个实例</span>
      </div>

      <nav class="fk-sidebar__nav">
        <For each={NAV}>
          {(item) => {
            const isActive = () => active(location.pathname, item.to);
            const count = () => badgeFor(item.to);
            return (
              <Tip label={item.label} side="right">
                <A
                  href={item.to}
                  class="fk-nav-item"
                  data-active={isActive() ? "" : undefined}
                  aria-current={isActive() ? "page" : undefined}
                >
                  <span class="fk-nav-item__mark" aria-hidden="true" />
                  <span class="fk-nav-item__icon" aria-hidden="true">
                    <AppIcon name={item.icon} size={18} filled={isActive()} />
                  </span>
                  <span class="fk-nav-item__text">
                    <span class="fk-nav-item__label">{item.label}</span>
                    <span class="fk-nav-item__hint">{item.hint}</span>
                  </span>
                  <Show when={count() > 0}>
                    <Badge tone="accent" size="sm" busy>{count()}</Badge>
                  </Show>
                </A>
              </Tip>
            );
          }}
        </For>
      </nav>

      <div class="fk-sidebar__spacer" />

      <div class="fk-sidebar__tools">
        <Tip label="设置" side="right">
          <A href="/settings" class="fk-nav-item fk-nav-item--compact" data-active={active(location.pathname, "/settings") ? "" : undefined}>
            <span class="fk-nav-item__mark" aria-hidden="true" />
            <span class="fk-nav-item__icon" aria-hidden="true"><AppIcon name="tune" size={18} /></span>
            <span class="fk-nav-item__text"><span class="fk-nav-item__label">设置</span></span>
          </A>
        </Tip>
        <Tip label={expanded() ? "收起侧栏" : "展开侧栏"} side="right">
          <button type="button" class="fk-sidebar__collapse" aria-label={expanded() ? "收起侧栏" : "展开侧栏"} onClick={toggle}>
            <AppIcon name="left_panel_close" size={16} class={expanded() ? undefined : "fk-sidebar__collapse-icon"} />
          </button>
        </Tip>
      </div>

      <Tip label={account() ? `当前账户：${account()!.username}` : "添加账户"} side="right">
        <A href="/accounts" class="fk-sidebar__account">
          <Avatar name={account()?.username ?? "?"} size="md" tone={account() ? "skin" : "neutral"} />
          <span class="fk-sidebar__account-text">
            <span class="fk-sidebar__account-name">{account()?.username ?? "添加账户"}</span>
            <span class="fk-sidebar__account-kind">
              {account()
                ? account()!.type === "yggdrasil"
                  ? "LittleSkin · 在线"
                  : "离线账户"
                : "尚未选择身份"}
            </span>
          </span>
          <Show when={account()}>
            <span class="fk-sidebar__online" aria-label="已选择账户" />
          </Show>
        </A>
      </Tip>
    </aside>
  );
}
