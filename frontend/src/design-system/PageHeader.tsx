import type { JSX } from "solid-js";
import { Show } from "solid-js";
import { Box } from "../ui";
import { AppIcon } from "./AppIcon";

export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: JSX.Element;
}

export function PageHeader(props: PageHeaderProps) {
  return (
    <Box
      class="fabric-page-header"
      sx={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 2,
        mb: 3,
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Box class="fabric-page-title" component="h1" sx={{ m: 0, fontSize: { xs: 26, md: 30 }, lineHeight: 1.2, fontWeight: 750, letterSpacing: "-.04em", color: "text.primary" }}>
          {props.title}
        </Box>
        <Show when={props.description}>
          <Box class="fabric-page-description" component="p" sx={{ m: 0, mt: 0.75, typography: "body2", color: "text.secondary" }}>
            {props.description}
          </Box>
        </Show>
      </Box>
      <Show when={props.actions}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>{props.actions}</Box>
      </Show>
    </Box>
  );
}

export interface SectionHeaderProps {
  title: string;
  trailing?: JSX.Element;
  icon?: string;
}

export function SectionHeader(props: SectionHeaderProps) {
  return (
    <Box class="fabric-section-header" sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
      <Show when={props.icon}>{(icon) => <AppIcon name={icon()} size={18} />}</Show>
      <Box sx={{ typography: "subtitle2", color: "text.secondary" }}>{props.title}</Box>
      <Show when={props.trailing}>
        <Box sx={{ ml: "auto" }}>{props.trailing}</Box>
      </Show>
    </Box>
  );
}
