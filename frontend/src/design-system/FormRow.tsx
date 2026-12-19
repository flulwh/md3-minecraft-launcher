import { Box, Stack, Typography, type SxProps, type Theme } from "../ui";
import type { JSX } from "solid-js";

export interface FormRowProps {
  label: string;
  description?: string;
  htmlFor?: string;
  children: JSX.Element;
  sx?: SxProps<Theme>;
}

export function FormRow(props: FormRowProps) {
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={{ xs: 0.5, sm: 2 }} sx={{ py: 1.5, alignItems: { sm: "center" }, ...(props.sx as object | undefined) } as never}
    >
      <Box sx={{ width: { sm: 220 }, flexShrink: 0 }}>
        <label for={props.htmlFor} style={{ display: "block", "font-size": "0.9375rem", "font-weight": "500" }}>
          {props.label}
        </label>
        {props.description && (
          <Typography variant="caption" sx={{ display: "block", color: "text.secondary", mt: 0.25 }}>
            {props.description}
          </Typography>
        )}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>{props.children}</Box>
    </Stack>
  );
}
