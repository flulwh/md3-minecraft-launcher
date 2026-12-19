import { Box } from "../ui";

import type { JSX } from "solid-js";

export function SectionHeader(props: { title: string; trailing?: JSX.Element }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", mb: 1.5 }}>
      <Box sx={{ typography: "subtitle2", color: "text.secondary" }}>{props.title}</Box>
      {props.trailing && <Box sx={{ ml: "auto" }}>{props.trailing}</Box>}
    </Box>
  );
}
