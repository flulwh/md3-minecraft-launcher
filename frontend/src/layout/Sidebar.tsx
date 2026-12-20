import { Box, ListItemButton, Tooltip, Typography } from "../ui";
import { useLocation, useNavigate } from "@solidjs/router";
import { createEffect, createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { FluMark } from "../design-system/brand/FluMark";
import { useAccounts } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";
import { SIDEBAR_WIDTH_EXPANDED, SIDEBAR_WIDTH_RAIL } from "../theme/tokens";
import { uiStore } from "../stores/uiStore";
import { useMotionPreferences } from "../motion";

const NAV = [
  { to: "/", icon: "space_dashboard", label: "启动" },
  { to: "/instances", icon: "view_in_ar", label: "实例" },
  { to: "/marketplace", icon: "explore", label: "市场" },
  { to: "/downloads", icon: "downloading", label: "下载" },
  { to: "/accounts", icon: "account_circle", label: "账户" },
  { to: "/settings", icon: "tune", label: "设置" },
];

function isActivePath(pathname: string, to: string): boolean {
  if (to === "/") return pathname === "/";
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function Sidebar(): JSX.Element {
  const motion = useMotionPreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const expanded = uiStore((s) => s.sidebarExpanded);
  const toggle = uiStore((s) => s.toggleSidebar);
  const accounts = useAccounts();
  const current = createMemo(() => resolveAccount() ?? accounts.data?.[0] ?? null);

  const activeIndex = createMemo(() => NAV.findIndex((item) => isActivePath(location.pathname, item.to)));
  const [indicatorTop, setIndicatorTop] = createSignal<number | null>(null);
  let navList: HTMLDivElement | undefined;

  createEffect(() => {
    const idx = activeIndex();
    expanded(); // reposition when the rail collapses/expands
    if (idx < 0 || !navList) {
      setIndicatorTop(null);
      return;
    }
    const items = navList.querySelectorAll<HTMLElement>("[data-nav-item]");
    const el = items[idx];
    if (el) setIndicatorTop(el.offsetTop + Math.max(0, (el.offsetHeight - 20) / 2));
  });

  return (
    <Box class="fabric-sidebar" component="nav" aria-label="主导航" sx={{
      width: expanded() ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_RAIL, flexShrink: 0,
      bgcolor: "background.paper", color: "text.primary", display: "flex", flexDirection: "column",
      transition: motion.reduce ? "none" : "width 220ms ease", overflow: "hidden", borderRight: "1px solid", borderColor: "divider",
    }}>
      <Box class="fabric-sidebar__brand" sx={{ px: expanded() ? 2.5 : 1, pt: 3, pb: 3, display: "flex", gap: 1.5, alignItems: "center", justifyContent: expanded() ? "flex-start" : "center" }}>
        <FluMark size={34} />
        <Show when={expanded()}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 750, fontSize: 21, lineHeight: 1, letterSpacing: "-.06em" }}>flu<span style={{ color: "#527c43" }}>.</span></Typography>
            <Typography sx={{ fontSize: 10, color: "text.secondary", mt: .5, letterSpacing: ".04em" }}>MINECRAFT 启动器</Typography>
          </Box>
        </Show>
      </Box>
      <Show when={expanded()}>
        <Typography sx={{ px: 3, mb: 1, fontSize: 11, color: "text.secondary" }}>导航</Typography>
      </Show>
      <Box class="fabric-sidebar__nav" ref={(el: HTMLDivElement) => { navList = el; }} sx={{ px: 1.25, display: "grid", gap: .25, position: "relative" }}>
        <Show when={indicatorTop() !== null}>
          <span
            aria-hidden="true"
            data-nav-indicator=""
            style={{
              position: "absolute",
              left: 0,
              top: `${indicatorTop() ?? 0}px`,
              width: "3px",
              height: "20px",
              background: "#6b9c57",
              "border-radius": "2px",
              "pointer-events": "none",
              transition: motion.reduce ? "none" : "top 260ms cubic-bezier(0.2, 0, 0, 1)",
            }}
          />
        </Show>
        <For each={NAV}>
          {(item, index) => (
            <Tooltip title={expanded() ? "" : item.label} placement="right">
              <ListItemButton
                component="button"
                aria-label={item.label}
                data-nav-item=""
                class={isActivePath(location.pathname, item.to) ? "active" : undefined}
                onClick={() => navigate(item.to)}
                sx={{
                  minHeight: 40, px: expanded() ? 1.5 : 0, justifyContent: expanded() ? "flex-start" : "center",
                  borderRadius: "5px", color: "text.secondary", gap: 1.5,
                  "&:hover": { bgcolor: "action.hover", color: "text.primary" },
                  "&.active": { bgcolor: "action.selected", color: "text.primary" },
                  ...(index() === 4 ? { mt: 1.5 } : {}),
                }}
              >
                <AppIcon name={item.icon} size={20} />
                <Show when={expanded()}>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 550, whiteSpace: "nowrap" }}>{item.label}</Typography>
                </Show>
              </ListItemButton>
            </Tooltip>
          )}
        </For>
      </Box>
      <Box sx={{ flex: 1 }} />
      <Box sx={{ borderTop: "1px solid", borderColor: "divider", p: 1.25, display: "flex", alignItems: "center", gap: .25 }}>
        <Tooltip title={current() ? `当前账户：${current()!.username}` : "添加账户"} placement="right">
          <ListItemButton component="button" onClick={() => navigate("/accounts")} sx={{ flex: 1, minWidth: 0, borderRadius: 2, p: .9, justifyContent: expanded() ? "flex-start" : "center", gap: 1.2, color: "text.primary" }}>
            <Box sx={{ width: 32, height: 32, bgcolor: "surfaceContainer", color: "text.primary", display: "grid", placeItems: "center", borderRadius: "5px", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>{current() ? current()!.username.slice(0, 2).toUpperCase() : <AppIcon name="person" size={18} />}</Box>
            <Show when={expanded()}>
              <Box sx={{ minWidth: 0 }}>
                <Typography noWrap sx={{ fontSize: 12.5, fontWeight: 650 }}>{current()?.username ?? "添加账户"}</Typography>
                <Typography noWrap sx={{ color: "text.secondary", fontSize: 10.5 }}>{current() ? (current()!.type === "yggdrasil" ? "LittleSkin 账户" : "离线账户") : "未选择账户"}</Typography>
              </Box>
            </Show>
          </ListItemButton>
        </Tooltip>
        <Show when={expanded()}>
          <Tooltip title="收起导航">
            <ListItemButton aria-label="收起导航栏" onClick={toggle} sx={{ flex: "none", p: .8, borderRadius: "4px", color: "text.secondary" }}>
              <AppIcon name="left_panel_close" size={18} />
            </ListItemButton>
          </Tooltip>
        </Show>
      </Box>
      <Show when={!expanded()}>
        <ListItemButton aria-label="展开导航栏" onClick={toggle} sx={{ justifyContent: "center", mb: 1 }}>
          <AppIcon name="menu" size={20} />
        </ListItemButton>
      </Show>
    </Box>
  );
}
