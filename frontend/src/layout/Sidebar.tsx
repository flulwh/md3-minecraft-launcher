import Box from "@mui/material/Box";
import ListItemButton from "@mui/material/ListItemButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { matchPath, NavLink, useLocation } from "react-router-dom";
import { LayoutGroup, motion } from "motion/react";
import { AppIcon } from "../design-system/AppIcon";
import { FluMark } from "../design-system/brand/FluMark";
import { useAccounts } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";
import { SIDEBAR_WIDTH_EXPANDED, SIDEBAR_WIDTH_RAIL } from "../theme/tokens";
import { uiStore } from "../stores/uiStore";
import { motionTokens, useMotionPreferences } from "../motion";

const NAV = [
  { to: "/", icon: "space_dashboard", label: "启动" },
  { to: "/instances", icon: "view_in_ar", label: "实例" },
  { to: "/marketplace", icon: "explore", label: "市场" },
  { to: "/downloads", icon: "downloading", label: "下载" },
  { to: "/accounts", icon: "account_circle", label: "账户" },
  { to: "/settings", icon: "tune", label: "设置" },
];

export function Sidebar() {
  const { reduce } = useMotionPreferences();
  const { pathname } = useLocation();
  const expanded = uiStore((s) => s.sidebarExpanded);
  const toggle = uiStore((s) => s.toggleSidebar);
  const accounts = useAccounts();
  const current = resolveAccount() ?? accounts.data?.[0] ?? null;
  return (
    <Box component="nav" aria-label="主导航" sx={{
      width: expanded ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_RAIL, flexShrink: 0,
      bgcolor: "background.paper", color: "text.primary", display: "flex", flexDirection: "column",
      transition: reduce ? "none" : "width 220ms ease", overflow: "hidden", borderRight: "1px solid", borderColor: "divider",
    }}>
      <Box sx={{ px: expanded ? 2.5 : 1, pt: 3, pb: 3, display: "flex", gap: 1.5, alignItems: "center", justifyContent: expanded ? "flex-start" : "center" }}>
        <FluMark size={34} />
        {expanded && <Box sx={{ minWidth: 0 }}><Typography sx={{ fontWeight: 750, fontSize: 21, lineHeight: 1, letterSpacing: "-.06em" }}>flu<span style={{ color: "#527c43" }}>.</span></Typography><Typography sx={{ fontSize: 10, color: "text.secondary", mt: .5, letterSpacing: ".04em" }}>MINECRAFT 启动器</Typography></Box>}
      </Box>
      {expanded && <Typography sx={{ px: 3, mb: 1, fontSize: 11, color: "text.secondary" }}>导航</Typography>}
      <LayoutGroup id="flu-navigation">
      <Box sx={{ px: 1.25, display: "grid", gap: .25 }}>
        {NAV.map((item, index) => (
          <Tooltip key={item.to} title={expanded ? "" : item.label} placement="right">
            <ListItemButton component={NavLink} to={item.to} end={item.to === "/"} aria-label={item.label} sx={{
              minHeight: 40, px: expanded ? 1.5 : 0, justifyContent: expanded ? "flex-start" : "center",
              borderRadius: "5px", color: "text.secondary", gap: 1.5,
              "&:hover": { bgcolor: "action.hover", color: "text.primary" },
              "&.active": { bgcolor: "action.selected", color: "text.primary" },
              ...(index === 4 ? { mt: 1.5 } : {}),
            }}>
              {matchPath({ path: item.to, end: item.to === "/" }, pathname) && <motion.span layoutId={reduce ? undefined : "active-navigation-indicator"} transition={motionTokens.spring.smooth} aria-hidden="true" style={{ position: "absolute", left: 0, width: 3, height: 20, background: "#6b9c57", borderRadius: 2 }} />}
              <AppIcon name={item.icon} size={20} />
              {expanded && <Typography sx={{ fontSize: 13.5, fontWeight: 550, whiteSpace: "nowrap" }}>{item.label}</Typography>}
            </ListItemButton>
          </Tooltip>
        ))}
      </Box>
      </LayoutGroup>
      <Box sx={{ flex: 1 }} />
      <Box sx={{ borderTop: "1px solid", borderColor: "divider", p: 1.25, display: "flex", alignItems: "center", gap: .25 }}>
        <Tooltip title={current ? `当前账户：${current.username}` : "添加账户"} placement="right">
          <ListItemButton component={NavLink} to="/accounts" sx={{ flex: 1, minWidth: 0, borderRadius: 2, p: .9, justifyContent: expanded ? "flex-start" : "center", gap: 1.2, color: "text.primary" }}>
            <Box sx={{ width: 32, height: 32, bgcolor: "surfaceContainer", color: "text.primary", display: "grid", placeItems: "center", borderRadius: "5px", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>{current ? current.username.slice(0, 2).toUpperCase() : <AppIcon name="person" size={18} />}</Box>
            {expanded && <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontSize: 12.5, fontWeight: 650 }}>{current?.username ?? "添加账户"}</Typography><Typography noWrap sx={{ color: "text.secondary", fontSize: 10.5 }}>{current ? (current.type === "yggdrasil" ? "LittleSkin 账户" : "离线账户") : "未选择账户"}</Typography></Box>}
          </ListItemButton>
        </Tooltip>
        {expanded && <Tooltip title="收起导航"><ListItemButton aria-label="收起导航栏" onClick={toggle} sx={{ flex: "none", p: .8, borderRadius: "4px", color: "text.secondary" }}><AppIcon name="left_panel_close" size={18} /></ListItemButton></Tooltip>}
      </Box>
      {!expanded && <ListItemButton aria-label="展开导航栏" onClick={toggle} sx={{ justifyContent: "center", mb: 1 }}><AppIcon name="menu" size={20} /></ListItemButton>}
    </Box>
  );
}
