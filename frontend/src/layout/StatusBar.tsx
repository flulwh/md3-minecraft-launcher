import { Box, Typography } from "../ui";
import { A } from "@solidjs/router";
import { createMemo, Show, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { useAccounts, useHealth } from "../hooks/queries";
import { downloadStore } from "../stores/downloadStore";
import { fmtSpeed } from "../lib/format";
import { STATUSBAR_HEIGHT } from "../theme/tokens";
import { uiStore } from "../stores/uiStore";
import { wsStore } from "../stores/wsStore";

export function StatusBar(): JSX.Element {
  const health = useHealth();
  const accounts = useAccounts();
  const connected = wsStore((s) => s.connected);
  const overrides = downloadStore((s) => s.overrides);
  const currentAccountId = uiStore((s) => s.currentAccountId);

  const active = createMemo(() => Object.values(overrides()).filter((t) => t.status === "downloading"));
  const speed = createMemo(() => active().reduce((sum, t) => sum + t.speedBps, 0));

  const account = createMemo(
    () =>
      accounts.data?.find((a) => a.id === currentAccountId()) ??
      accounts.data?.find((a) => a.type === "yggdrasil") ??
      accounts.data?.[0] ??
      null,
  );

  return (
    <Box
      component="footer"
      sx={{
        height: STATUSBAR_HEIGHT,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        gap: 2,
        px: 2,
        bgcolor: "surfaceContainerLow",
        borderTop: 1,
        borderColor: "divider",
      }}
    >
      <Box role="status" aria-live="polite" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        <Box
          aria-hidden="true"
          sx={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            bgcolor: connected() && health.isSuccess ? "success.main" : health.isError ? "error.main" : "text.disabled",
          }}
        />
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          {connected() && health.isSuccess ? "服务已连接" : "服务未连接"}
        </Typography>
      </Box>

      <Box sx={{ flex: 1 }} />

      <Show when={speed() > 0}>
        <Typography
          component={A}
          href="/downloads"
          variant="caption"
          sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "text.secondary", textDecoration: "none", "&:hover": { color: "text.primary" } }}
        >
          <AppIcon name="download" size={14} />
          {active().length} 个任务 · {fmtSpeed(speed())}
        </Typography>
      </Show>

      <Typography
        component={A}
        href="/accounts"
        variant="caption"
        sx={{ display: "flex", alignItems: "center", gap: 0.75, color: "text.secondary", textDecoration: "none", "&:hover": { color: "text.primary" } }}
      >
        <AppIcon name="person" size={14} />
        {account()?.username ?? "未选择账户"}
      </Typography>
    </Box>
  );
}
