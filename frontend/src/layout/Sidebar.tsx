import Box from "@mui/material/Box";
import ListItemButton from "@mui/material/ListItemButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { NavLink } from "react-router-dom";
import { AppIcon } from "../design-system/AppIcon";
import { useAccounts } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";
import { SIDEBAR_WIDTH_EXPANDED, SIDEBAR_WIDTH_RAIL } from "../theme/tokens";
import { uiStore } from "../stores/uiStore";

const NAV = [
  { to: "/", icon: "space_dashboard", label: "启动" },
  { to: "/instances", icon: "view_in_ar", label: "实例" },
  { to: "/marketplace", icon: "explore", label: "市场" },
  { to: "/downloads", icon: "downloading", label: "下载" },
  { to: "/accounts", icon: "account_circle", label: "账户" },
  { to: "/settings", icon: "tune", label: "设置" },
];

export function Sidebar() {
  const expanded = uiStore((s) => s.sidebarExpanded);
  const toggle = uiStore((s) => s.toggleSidebar);
  const accounts = useAccounts();
  const current = resolveAccount() ?? accounts.data?.[0] ?? null;
  return (
    <Box component="nav" aria-label="主导航" sx={{
      width: expanded ? SIDEBAR_WIDTH_EXPANDED : SIDEBAR_WIDTH_RAIL, flexShrink: 0,
      bgcolor: "#1d222b", color: "#e7eaf0", display: "flex", flexDirection: "column",
      transition: "width 220ms ease", overflow: "hidden", borderRight: "1px solid rgba(255,255,255,.06)",
    }}>
      <Box sx={{ px: expanded ? 2.5 : 1, pt: 3, pb: 3, display: "flex", gap: 1.5, alignItems: "center", justifyContent: expanded ? "flex-start" : "center" }}>
        <Box sx={{ width: 36, height: 36, display: "grid", placeItems: "center", borderRadius: "4px", bgcolor: "#4e73a8", color: "#ffffff", flexShrink: 0 }}>
          <AppIcon name="deployed_code" size={21} />
        </Box>
        {expanded && <Box sx={{ minWidth: 0 }}><Typography sx={{ fontWeight: 700, fontSize: 14, lineHeight: 1.25 }}>Minecraft</Typography><Typography sx={{ fontSize: 11, color: "#939dab", mt: .3 }}>启动器</Typography></Box>}
      </Box>
      {expanded && <Typography sx={{ px: 3, mb: 1, fontSize: 11, color: "#8994a3" }}>导航</Typography>}
      <Box sx={{ px: 1.25, display: "grid", gap: .25 }}>
        {NAV.map((item, index) => (
          <Tooltip key={item.to} title={expanded ? "" : item.label} placement="right">
            <ListItemButton component={NavLink} to={item.to} end={item.to === "/"} sx={{
              minHeight: 40, px: expanded ? 1.5 : 0, justifyContent: expanded ? "flex-start" : "center",
              borderRadius: "4px", color: "#a9b2bf", gap: 1.5,
              "&:hover": { bgcolor: "rgba(255,255,255,.06)", color: "white" },
              "&.active": { bgcolor: "#303b4b", color: "#ffffff", "&:before": { content: '""', position: "absolute", left: 0, height: 20, width: 2, borderRadius: 0, bgcolor: "#8cb5ef" } },
              ...(index === 4 ? { mt: 1.5 } : {}),
            }}>
              <AppIcon name={item.icon} size={20} />
              {expanded && <Typography sx={{ fontSize: 13.5, fontWeight: 550, whiteSpace: "nowrap" }}>{item.label}</Typography>}
            </ListItemButton>
          </Tooltip>
        ))}
      </Box>
      <Box sx={{ flex: 1 }} />
      <Box sx={{ borderTop: "1px solid rgba(255,255,255,.08)", p: 1.25, display: "flex", alignItems: "center", gap: .25 }}>
        <Tooltip title={current ? `当前账户：${current.username}` : "添加账户"} placement="right">
          <ListItemButton component={NavLink} to="/accounts" sx={{ flex: 1, minWidth: 0, borderRadius: 2, p: .9, justifyContent: expanded ? "flex-start" : "center", gap: 1.2, color: "#edf0f5" }}>
            <Box sx={{ width: 32, height: 32, bgcolor: "#465b76", color: "#edf2fa", display: "grid", placeItems: "center", borderRadius: "5px", fontWeight: 700, fontSize: 12, flexShrink: 0 }}>{current ? current.username.slice(0, 2).toUpperCase() : <AppIcon name="person" size={18} />}</Box>
            {expanded && <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontSize: 12.5, fontWeight: 650 }}>{current?.username ?? "添加账户"}</Typography><Typography noWrap sx={{ color: "#929eae", fontSize: 10.5 }}>{current ? (current.type === "yggdrasil" ? "LittleSkin 账户" : "离线账户") : "未选择账户"}</Typography></Box>}
          </ListItemButton>
        </Tooltip>
        {expanded && <Tooltip title="收起导航"><ListItemButton aria-label="收起导航栏" onClick={toggle} sx={{ flex: "none", p: .8, borderRadius: "4px", color: "#a9b2bf" }}><AppIcon name="left_panel_close" size={18} /></ListItemButton></Tooltip>}
      </Box>
      {!expanded && <ListItemButton aria-label="展开导航栏" onClick={toggle} sx={{ justifyContent: "center", mb: 1 }}><AppIcon name="menu" size={20} /></ListItemButton>}
    </Box>
  );
}
