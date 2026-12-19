import { Avatar } from "../ui";
import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { Chip } from "../ui";
import { Typography } from "../ui";
import { Show } from "solid-js";
import type { PublicAccount } from "../api/types";
import { uiStore } from "../stores/uiStore";

export function AccountCard(props: {
  account: PublicAccount;
  onRemove: () => void;
  onSwitch: () => void;
}) {
  const currentId = uiStore((s) => s.currentAccountId);
  const isCurrent = () => currentId() === props.account.id;
  const isYggdrasil = () => props.account.type === "yggdrasil";

  return (
    <Card
      sx={{
        p: 2,
        display: "flex",
        flexDirection: "column",
        gap: 1.25,
        ...(isCurrent() && { borderColor: "primary.main" }),
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        <Avatar
          sx={{ bgcolor: isYggdrasil() ? "tertiary.container" : "secondary.container", color: isYggdrasil() ? "tertiary.onContainer" : "secondary.onContainer", fontWeight: 600 }}
        >
          {props.account.username.slice(0, 2).toUpperCase()}
        </Avatar>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="subtitle1" noWrap sx={{ fontWeight: 600 }}>
            {props.account.username}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", fontFamily: "monospace" }} noWrap>
            {props.account.profiles[0]?.id ?? props.account.id}
          </Typography>
        </Box>
        <Show when={isCurrent()}>
          <Chip size="small" color="primary" label="当前账户" />
        </Show>
      </Box>

      <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
        <Chip
          size="small"
          variant="outlined"
          sx={isYggdrasil() ? { color: "tertiary.main", borderColor: "tertiary.main" } : undefined}
          label={isYggdrasil() ? "LittleSkin 账户" : "离线账户"}
        />
        <Show when={isYggdrasil()}>
          <Chip
            size="small"
            variant="outlined"
            color={props.account.hasStoredCredentials ? "success" : "warning"}
            label={props.account.hasStoredCredentials ? "凭据已保存" : "无保存凭据"}
          />
        </Show>
      </Box>

      <Box sx={{ display: "flex", gap: 1, mt: "auto" }}>
        <Show when={!isCurrent()}>
          <Button size="small" onClick={() => props.onSwitch()}>
            设为当前
          </Button>
        </Show>
        <Button size="small" color="error" onClick={() => props.onRemove()} sx={{ ml: "auto" }}>
          移除
        </Button>
      </Box>
    </Card>
  );
}
