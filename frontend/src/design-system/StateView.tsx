import type { JSX } from "solid-js";
import { Show } from "solid-js";
import { Alert } from "../ui";
import { Box } from "../ui";
import { Button } from "../ui";
import { Skeleton } from "../ui";
import { AppIcon } from "./AppIcon";

export interface StateViewProps {
  loading: boolean;
  error?: unknown;
  empty?: boolean;
  onRetry?: () => void;
  skeleton?: JSX.Element;
  emptyIcon?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: JSX.Element;
  children: JSX.Element;
}

function DefaultSkeleton() {
  return (
    <Box sx={{ display: "grid", gap: 1.5 }}>
      <Skeleton variant="rectangular" height={56} sx={{ borderRadius: 2 }} />
      <Skeleton variant="rectangular" height={40} sx={{ borderRadius: 2 }} />
      <Skeleton variant="rectangular" height={40} width="80%" sx={{ borderRadius: 2 }} />
    </Box>
  );
}

export function StateView(props: StateViewProps) {
  const errorMessage = () => (props.error instanceof Error ? props.error.message : String(props.error));

  return (
    <Show when={!props.loading} fallback={<>{props.skeleton ?? <DefaultSkeleton />}</>}>
      <Show
        when={props.error === undefined || props.error === null}
        fallback={
          <Alert
            severity="error"
            icon={<AppIcon name="error" size={16} />}
            action={
              <Show when={props.onRetry}>
                <Button color="inherit" size="small" onClick={() => props.onRetry?.()}>
                  重试
                </Button>
              </Show>
            }
            sx={{ borderRadius: 2 }}
          >
            {errorMessage()}
          </Alert>
        }
      >
        <Show
          when={!props.empty}
          fallback={
            <Box
              role="status"
              sx={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
                py: 8,
                px: 3,
                gap: 1,
              }}
            >
              <Box
                sx={{
                  width: 32,
                  height: 32,
                  borderRadius: "var(--c-r, 8px)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  bgcolor: "surfaceContainerHigh",
                  color: "text.secondary",
                  mb: 1,
                }}
              >
                <AppIcon name={props.emptyIcon ?? "inbox"} size={18} />
              </Box>
              <Box sx={{ typography: "h6" }}>{props.emptyTitle ?? "暂无内容"}</Box>
              <Show when={props.emptyDescription}>
                <Box sx={{ typography: "body2", color: "text.secondary", maxWidth: 360 }}>
                  {props.emptyDescription}
                </Box>
              </Show>
              <Show when={props.emptyAction}>
                <Box sx={{ mt: 2 }}>{props.emptyAction}</Box>
              </Show>
            </Box>
          }
        >
          {props.children}
        </Show>
      </Show>
    </Show>
  );
}
