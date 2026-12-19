import { Box } from "../ui";
import { Card } from "../ui";
import { Chip } from "../ui";
import { Typography } from "../ui";
import { A } from "@solidjs/router";
import { Show } from "solid-js";
import type { MarketItemSummary } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";

const TYPE_LABELS: Record<string, string> = {
  mod: "Mod",
  modpack: "整合包",
  resourcepack: "资源包",
  shader: "光影",
  world: "存档",
};

function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

export function MarketItemCard(props: { item: MarketItemSummary }) {
  return (
    <Card
      component={A}
      href={`/marketplace/item/${encodeURIComponent(props.item.id)}`}
      sx={{
        p: 1.75,
        display: "flex",
        color: "text.primary",
        textDecoration: "none",
        gap: 1.75,
        cursor: "pointer",
        borderRadius: 3,
        transition: "transform 200ms ease, border-color 200ms ease, box-shadow 200ms ease",
        "&:hover": {
          borderColor: "#a3bd9a",
        },
      }}
    >
      <Show
        when={props.item.iconUrl}
        fallback={
          <Box
            sx={{
              width: 52,
              height: 52,
              borderRadius: 2,
              flexShrink: 0,
              bgcolor: "surfaceContainerHigh",
              color: "text.secondary",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <AppIcon name="extension" size={24} />
          </Box>
        }
      >
        <Box
          component="img"
          src={props.item.iconUrl}
          alt=""
          loading="lazy"
          sx={{
            width: 52,
            height: 52,
            borderRadius: 2,
            flexShrink: 0,
            objectFit: "cover",
          }}
        />
      </Show>

      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <Typography variant="subtitle1" noWrap sx={{ fontWeight: 600, flex: 1 }}>
            {props.item.name}
          </Typography>
          <Chip size="small" label={typeLabel(props.item.type)} sx={{ height: 20, fontSize: 11 }} />
        </Box>
        <Box
          sx={{
            typography: "body2",
            color: "text.secondary",
            mt: 0.25,
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            minHeight: "2.5em",
          }}
        >
          {props.item.description || "暂无简介"}
        </Box>
        <Box sx={{ typography: "caption", color: "text.secondary", mt: 0.5, display: "flex", alignItems: "center", gap: 1.5 }}>
          <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.4 }}>
            <AppIcon name="download" size={14} />
            {props.item.downloads.toLocaleString("zh-CN")}
          </Box>
          <Show when={props.item.author}>
            <Typography component="span" noWrap sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {props.item.author}
            </Typography>
          </Show>
        </Box>
      </Box>
    </Card>
  );
}
