import { NAV_NAMES } from "../lib/navNames";
import { createEffect, createMemo, createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { createOverlayPresence } from "../fluid/dialogIsland";
import { Kbd, cx } from "../fabrickit";
import { useInstances } from "../hooks/queries";
import { loaderLabel } from "../lib/format";
import { startLaunch } from "../lib/actions";
import { uiStore } from "../stores/uiStore";
import { workspaceStore } from "../stores/workspaceStore";
import { downloadText } from "../lib/toolkit";
import { toast } from "../stores/toastStore";

interface Command {
  id: string;
  icon: string;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

export function CommandPalette(): JSX.Element {
  const open = uiStore((state) => state.paletteOpen);
  const presence = createOverlayPresence(open);
  const setOpen = uiStore((state) => state.setPaletteOpen);
  const [query, setQuery] = createSignal("");
  const [activeIndex, setActiveIndex] = createSignal(0);
  let input: HTMLInputElement | undefined;
  let previous: HTMLElement | null = null;
  const navigate = useNavigate();
  const instances = useInstances();

  const commands = createMemo<Command[]>(() => {
    const nav: Command[] = [
      { id: "nav-home", icon: "home", label: `前往${NAV_NAMES.home}`, group: "页面", run: () => navigate("/") },
      { id: "nav-instances", icon: "widgets", label: `前往${NAV_NAMES.instances}`, group: "页面", run: () => navigate("/instances") },
      { id: "nav-marketplace", icon: "storefront", label: `前往${NAV_NAMES.market}`, group: "页面", run: () => navigate("/marketplace") },
      { id: "nav-downloads", icon: "download", label: `前往${NAV_NAMES.versions}`, group: "页面", run: () => navigate("/versions") },
      { id: "nav-tasks", icon: "downloading", label: `前往${NAV_NAMES.downloads}`, group: "页面", run: () => navigate("/downloads") },
      { id: "nav-multiplayer", icon: "public", label: `前往${NAV_NAMES.multiplayer}`, group: "页面", run: () => navigate("/multiplayer") },
      { id: "nav-accounts", icon: "account_circle", label: `前往${NAV_NAMES.accounts}`, group: "页面", run: () => navigate("/accounts") },
      { id: "nav-studio", icon: "space_dashboard", label: `前往${NAV_NAMES.studio}`, hint: "集合、统计与工具", group: "页面", run: () => navigate("/studio") },
      { id: "nav-settings", icon: "settings", label: `前往${NAV_NAMES.settings}`, group: "页面", run: () => navigate("/settings") },
      { id: "nav-help", icon: "help", label: `前往${NAV_NAMES.help}`, hint: "安装、导入与排查", group: "页面", run: () => navigate("/help") },
      { id: "nav-utilities", icon: "handyman", label: `前往${NAV_NAMES.utilities}`, hint: "设置页中的换算、哈希与目录", group: "页面", run: () => navigate("/settings?tab=utilities") },
    ];
    const actions: Command[] = [
      {
        id: "action-new-instance",
        icon: "add",
        label: "新建 Minecraft 实例",
        hint: "打开创建实例对话框",
        group: "操作",
        run: () => navigate("/instances?new=1"),
      },
      {
        id: "action-theme",
        icon: "palette",
        label: "切换浅色 / 深色主题",
        hint: "也可以在侧栏菜单切换",
        group: "操作",
        run: () => {
          const current = document.documentElement.dataset.theme;
          uiStore.getState().setMode(current === "dark" ? "light" : "dark");
          toast.success("主题已切换");
        },
      },
      {
        id: "action-density",
        icon: "list_alt",
        label: "切换界面密度",
        hint: "舒适 / 紧凑",
        group: "操作",
        run: () => {
          const next = workspaceStore.getState().density === "compact" ? "comfortable" : "compact";
          workspaceStore.getState().setDensity(next);
          toast.success(next === "compact" ? "已切换为紧凑密度" : "已切换为舒适密度");
        },
      },
      {
        id: "action-workspace",
        icon: "backup",
        label: "导出本地工作区",
        hint: "集合、备注、收藏与 JVM 预设",
        group: "操作",
        run: () => {
          downloadText("flu-workspace.json", workspaceStore.getState().exportWorkspace(), "application/json");
          toast.success("工作区已导出");
        },
      },
      {
        id: "action-tools",
        icon: "fact_check",
        label: "打开崩溃分析器",
        hint: "粘贴日志匹配错误签名",
        group: "工具",
        run: () => navigate("/studio?tab=tools"),
      },
      {
        id: "action-insights",
        icon: "schedule",
        label: "查看游玩统计",
        hint: "近 14 天会话与实例排行",
        group: "工具",
        run: () => navigate("/studio?tab=insights"),
      },
    ];
    const play: Command[] = (instances.data ?? []).map((instance) => ({
      id: `inst-${instance.id}`,
      icon: "play_arrow",
      label: `启动「${instance.name}」`,
      hint: `Minecraft ${instance.minecraftVersion} · ${loaderLabel(instance.loader)}`,
      group: "实例",
      run: () => {
        void startLaunch(instance.id);
        navigate(`/instances/${instance.id}`);
      },
    }));
    return [...actions, ...play, ...nav];
  });

  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (!q) return commands();
    return commands().filter((command) =>
      command.label.toLowerCase().includes(q) || (command.hint?.toLowerCase().includes(q) ?? false),
    );
  });

  createEffect(() => {
    if (!open()) return;
    setQuery("");
    setActiveIndex(0);
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => input?.focus(), 40);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    });
  });

  createEffect(() => {
    query();
    setActiveIndex(0);
  });

  const run = (command: Command | undefined): void => {
    if (!command) return;
    setOpen(false);
    command.run();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      queueMicrotask(() => document.getElementById(`command-option-${activeIndex()}`)?.scrollIntoView?.({ block: "nearest" }));
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered().length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(filtered()[activeIndex()]);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, filtered().length - 1));
    }
  };

  return (
    <Portal>
      <Show when={presence.visible()}>
        <div ref={presence.ref} class="fk-command-layer" inert={!open()} aria-hidden={!open() || undefined}
          onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <div class="fk-command" role="dialog" aria-modal="true" aria-label="命令面板">
            <div class="fk-command__head">
              <AppIcon name="search" size={18} />
              <input
                ref={input}
                class="fk-command__input"
                type="text"
                placeholder="搜索实例或页面…"
                value={query()}
                aria-label="命令搜索"
                role="combobox"
                aria-expanded="true"
                aria-controls="command-list"
                aria-activedescendant={filtered()[activeIndex()] ? `command-option-${activeIndex()}` : undefined}
                onInput={(event) => setQuery(event.currentTarget.value)}
                onKeyDown={onKeyDown}
              />
              <Kbd>Esc</Kbd>
            </div>
            <div class="fk-command__meta" role="status" aria-live="polite">
              {query() ? `${filtered().length} 个结果` : "快速跳转或启动一个实例"}
            </div>
            <Show
              when={filtered().length > 0}
              fallback={<div class="fk-command__empty">没有匹配的结果</div>}
            >
              <div id="command-list" class="fk-command__list" role="listbox" aria-label="搜索结果">
                <For each={filtered()}>
                  {(command, index) => (
                    <button
                      id={`command-option-${index()}`}
                      type="button"
                      role="option"
                      class={cx("fk-command__item", index() === activeIndex() && "is-active")}
                      aria-selected={index() === activeIndex()}
                      onMouseEnter={() => setActiveIndex(index())}
                      onClick={() => run(command)}
                    >
                      <span class="fk-command__icon" aria-hidden="true"><AppIcon name={command.icon} size={17} /></span>
                      <span class="fk-command__label">{command.label}</span>
                      <Show when={command.hint}><span class="fk-command__hint">{command.hint}</span></Show>
                      <span class="fk-command__group">{command.group}</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <footer class="fk-command__foot">
              <span><Kbd>↑</Kbd><Kbd>↓</Kbd> 选择</span>
              <span><Kbd>↵</Kbd> 执行</span>
              <span><Kbd>Esc</Kbd> 关闭</span>
            </footer>
          </div>
        </div>
      </Show>
    </Portal>
  );
}
