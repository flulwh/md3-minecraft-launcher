import { For, Show } from "solid-js";
import { A } from "@solidjs/router";
import type { InstanceDto } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { AccountChip } from "./AccountChip";
import { InstallStatusChip } from "./InstallStatusChip";
import { InstanceActions } from "./InstanceActions";
import { InstanceCover } from "./InstanceCover";
import { useUpdateInstance } from "../hooks/queries";
import { startLaunch, stopSession } from "../lib/actions";
import { fmtBytes, fmtRelative, loaderLabel } from "../lib/format";
import { launchStore } from "../stores/launchStore";
import { Badge, Button, IconButton } from "../fabrickit";
import { useNavigate } from "@solidjs/router";

export interface InstanceCardProps {
  instance: InstanceDto;
  lastPlayedAt?: string | null;
  onEdit?: (instance: InstanceDto) => void;
  /** Intercepts the card link while the page is in bulk-selection mode. */
  onClick?: () => void;
}

export function InstanceCard(props: InstanceCardProps) {
  const navigate = useNavigate();
  const updateInstance = useUpdateInstance(() => props.instance.id);
  const phase = launchStore((s) => s.byInstance[props.instance.id]?.phase ?? "idle");
  const runningLike = () => ["running", "launching"].includes(phase());
  const detailHref = () => `/instances/${props.instance.id}`;

  return (
    <article
      class="fk-card instance-card"
      data-running={runningLike() || undefined}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest("button, a, input, textarea, select, .fk-account-chip, [role='menu']")) return;
        if (props.onClick) {
          props.onClick();
          return;
        }
        navigate(detailHref());
      }}
    >
      <A
        class="instance-card__link"
        href={detailHref()}
        aria-label={`打开实例 ${props.instance.name}`}
        onClick={(event) => {
          if (!props.onClick) return;
          event.preventDefault();
          props.onClick();
        }}
      />
      <header class="instance-card__head">
        <InstanceCover name={props.instance.name} iconPath={props.instance.iconPath} size="lg" />
        <div class="instance-card__identity">
          <h3 class="instance-card__name" title={props.instance.name}>{props.instance.name}</h3>
          <p class="instance-card__sub">Minecraft {props.instance.minecraftVersion} · {loaderLabel(props.instance.loader)}</p>
        </div>
        <div class="instance-card__tools">
          <IconButton
            label={props.instance.favorite ? "取消收藏" : "收藏"}
            size="sm"
            class={props.instance.favorite ? "is-favorite" : undefined}
            onClick={(event) => {
              event.stopPropagation();
              updateInstance.mutate({ favorite: !props.instance.favorite });
            }}
          >
            <AppIcon name="star" size={17} filled={props.instance.favorite} />
          </IconButton>
          <InstanceActions instance={props.instance} onEdit={props.onEdit} />
        </div>
      </header>

      <div class="instance-card__badges">
        <AccountChip instanceId={props.instance.id} />
        <InstallStatusChip instanceId={props.instance.id} status={props.instance.status} />
        <Show when={runningLike() || phase() === "crashed"}>
          <Badge size="sm" tone={runningLike() ? "success" : "danger"} busy={phase() === "launching"}>
            <AppIcon name={runningLike() ? "sports_esports" : "error"} size={11} filled={runningLike()} />
            {phase() === "running" ? "运行中" : phase() === "launching" ? "启动中" : "上次异常退出"}
          </Badge>
        </Show>
      </div>

      <Show when={props.instance.tags.length > 0}>
        <div class="instance-card__tags">
          <For each={props.instance.tags}>
            {(tag) => (
              <Badge size="sm" tone="outline">
                <AppIcon name="label" size={10} />
                {tag}
              </Badge>
            )}
          </For>
        </div>
      </Show>

      <footer class="instance-card__foot">
        <div class="instance-card__facts">
          <span>{fmtBytes((props.instance.memoryMaxMb ?? 0) * 1024 * 1024)} 内存</span>
          <span class="home-hero__dot" />
          <span>{fmtRelative(props.lastPlayedAt)}</span>
        </div>
        <div class="instance-card__cta">
          <Show
            when={runningLike() || phase() === "stopping"}
            fallback={
              <Button
                size="sm"
                variant={phase() === "crashed" ? "soft" : "primary"}
                icon={<AppIcon name={phase() === "crashed" ? "build" : "play_arrow"} size={14} filled={phase() !== "crashed"} />}
                onClick={() =>
                  phase() === "crashed" ? navigate(detailHref()) : void startLaunch(props.instance.id)
                }
              >
                {phase() === "crashed" ? "查看诊断" : "启动"}
              </Button>
            }
          >
            <Button size="sm" variant="danger" icon={<AppIcon name="stop" size={13} filled />} loading={phase() === "stopping"} disabled={phase() === "stopping"} onClick={() => void stopSession(props.instance.id)}>
              停止
            </Button>
          </Show>
        </div>
      </footer>
    </article>
  );
}
