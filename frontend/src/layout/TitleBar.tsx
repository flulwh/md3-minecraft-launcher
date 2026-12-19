import { Box, Divider, IconButton, Tooltip } from "../ui";
import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { TITLEBAR_HEIGHT } from "../theme/tokens";
import { uiStore } from "../stores/uiStore";

function WindowButton(props: {
  icon: string;
  label: string;
  danger?: boolean;
  onClick: () => void;
}): JSX.Element {
  return (
    <Tooltip title={props.label}>
      <IconButton
        aria-label={props.label}
        onClick={props.onClick}
        disableRipple
        sx={{
          borderRadius: 0,
          height: TITLEBAR_HEIGHT,
          width: 44,
          color: "text.secondary",
          "&:hover": { bgcolor: "action.hover", color: "text.primary" },
          ...(props.danger && { "&:hover": { bgcolor: "error.main", color: "error.contrastText" } }),
        }}
      >
        <AppIcon name={props.icon} size={18} />
      </IconButton>
    </Tooltip>
  );
}

export function TitleBar(): JSX.Element {
  const ext = window.launcher;
  const [maximized, setMaximized] = createSignal(false);

  onMount(() => {
    if (!ext) return;
    let disposed = false;
    void ext.isMaximized().then((value) => {
      if (!disposed) setMaximized(value);
    });
    const off = ext.onMaximizedChange((value) => setMaximized(value));
    onCleanup(() => {
      disposed = true;
      off();
    });
  });

  return (
    <Box
      sx={{
        height: TITLEBAR_HEIGHT,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        pl: 1.5,
        bgcolor: "background.paper",
        borderBottom: 1,
        borderColor: "divider",
        ...(ext ? { "-webkit-app-region": "drag" } : {}),
      }}
    >
      <Box sx={{ typography: "caption", fontWeight: 650, color: "text.secondary", userSelect: "none", letterSpacing: ".04em" }}>
        flu <Box component="span" sx={{ color: "text.disabled", fontWeight: 400, mx: 1 }}>/</Box> Minecraft 启动器
      </Box>
      <Box sx={{ flexGrow: 1 }} />
      <Box component="button" onClick={() => uiStore.getState().setPaletteOpen(true)} aria-label="打开命令面板" sx={{
        display: "flex", alignItems: "center", gap: 1, border: 0, bgcolor: "transparent", color: "text.secondary", cursor: "pointer", mr: 2, font: "inherit", fontSize: 12,
        ...(ext ? { "-webkit-app-region": "no-drag" } : {}),
      }}><AppIcon name="search" size={16} /> 快速搜索 <Box component="span" sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, px: .6, fontSize: 10 }}>Ctrl K</Box></Box>
      {ext && (
        <Box sx={{ display: "flex", ...(ext ? { "-webkit-app-region": "no-drag" } : {}) }}>
          <WindowButton icon="remove" label="最小化" onClick={() => void ext.minimize()} />
          <WindowButton
            icon={maximized() ? "filter_none" : "crop_square"}
            label={maximized() ? "还原" : "最大化"}
            onClick={() => void ext.maximizeToggle()}
          />
          <WindowButton icon="close" label="关闭" danger onClick={() => void ext.close()} />
        </Box>
      )}
      {!ext && <Divider flexItem orientation="vertical" sx={{ mr: 2 }} />}
    </Box>
  );
}
