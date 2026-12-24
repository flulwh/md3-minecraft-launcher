import { Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { InstallPhase } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { Badge, type BadgeTone, Tip } from "../fabrickit";
import { INSTALL_PHASE_LABEL, installPhaseColor } from "../lib/installPhase";
import { installStore } from "../stores/installStore";

function phaseIcon(phase: InstallPhase): string {
  switch (phase) {
    case "PAUSED": return "pause";
    case "FAILED": return "error";
    case "READY": return "check_circle";
    case "CANCELLED":
    case "CANCELLING": return "close";
    default: return "sync";
  }
}

export function InstallStatusChip(props: { instanceId: string; status: string }) {
  const navigate = useNavigate();
  const snap = installStore((state) => state.active[props.instanceId]);
  const tone = (phase: InstallPhase): BadgeTone => {
    const color = installPhaseColor(phase);
    return color === "success" ? "success" : color === "error" ? "danger" : color === "warning" ? "warning" : color === "info" ? "accent" : "neutral";
  };

  return (
    <Show
      when={snap()}
      fallback={
        <Show
          when={props.status === "BROKEN"}
          fallback={
            <Show when={props.status === "CREATED"}>
              <Badge size="sm" tone="warning">未安装</Badge>
            </Show>
          }
        >
          <button type="button" class="fk-badge-button" onClick={(event) => { event.stopPropagation(); navigate(`/instances/${props.instanceId}?tab=settings`); }}>
            <Badge size="sm" tone="danger"><AppIcon name="build" size={11} />需修复</Badge>
          </button>
        </Show>
      }
    >
      {(state) => (
        <Tip label={state().message ? `${INSTALL_PHASE_LABEL[state().phase]}：${state().message}` : INSTALL_PHASE_LABEL[state().phase]}>
          <Badge size="sm" tone={tone(state().phase)} busy={!["PAUSED", "FAILED", "CANCELLED", "CANCELLING"].includes(state().phase)}>
            <AppIcon name={phaseIcon(state().phase)} size={11} />
            {INSTALL_PHASE_LABEL[state().phase]}
          </Badge>
        </Tip>
      )}
    </Show>
  );
}
