import { Show } from "solid-js";
import { Chip } from "../ui";
import { useNavigate } from "@solidjs/router";
import type { InstallPhase } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { INSTALL_PHASE_LABEL, installPhaseColor } from "../lib/installPhase";
import { installStore } from "../stores/installStore";

function phaseIcon(phase: InstallPhase): string {
  switch (phase) {
    case "PAUSED":
      return "pause_circle";
    case "FAILED":
      return "error";
    case "READY":
      return "check_circle";
    case "CANCELLED":
    case "CANCELLING":
      return "cancel";
    default:
      return "sync";
  }
}

/**
 * Install status shown on instance cards. Uses the live WebSocket snapshot when
 * one exists (so it stays in sync with the detail panel / download center even
 * during PAUSED or intermediate phases), and falls back to the persisted DB
 * status when no install session is active.
 */
export function InstallStatusChip(props: {
  instanceId: string;
  status: string;
}) {
  const navigate = useNavigate();
  const snap = installStore((s) => s.active[props.instanceId]);

  return (
    <Show
      when={snap()}
      fallback={
        <Show
          when={props.status === "BROKEN"}
          fallback={
            <Show
              when={props.status === "CREATED"}
              fallback={
                <Show when={props.status === "INSTALLING" || props.status === "UPDATING"}>
                  <Chip size="small" color="info" label="安装中" />
                </Show>
              }
            >
              <Chip size="small" color="warning" label="未安装" />
            </Show>
          }
        >
          <Chip
            size="small"
            color="error"
            icon={<AppIcon name="build" size={13} filled />}
            clickable
            label="需修复"
            title="点击进入修复入口"
            onClick={(e: MouseEvent) => {
              e.stopPropagation();
              navigate(`/instances/${props.instanceId}?tab=settings`);
            }}
          />
        </Show>
      }
    >
      {(s) => (
        <Chip
          size="small"
          color={installPhaseColor(s().phase)}
          icon={<AppIcon name={phaseIcon(s().phase)} size={13} filled />}
          label={INSTALL_PHASE_LABEL[s().phase]}
          title={s().message ? `${INSTALL_PHASE_LABEL[s().phase]}：${s().message}` : INSTALL_PHASE_LABEL[s().phase]}
        />
      )}
    </Show>
  );
}
