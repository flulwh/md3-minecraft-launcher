import { For, Show } from "solid-js";
import type { HealthStatus } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { useInstanceHealth, useRepairInstance } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { fmtBytes } from "../lib/format";
import { Badge, Button, ErrorState, IconButton, Skeleton, Tip, type BadgeTone } from "../fabrickit";

const STATUS_META: Record<HealthStatus, { tone: BadgeTone; icon: string; label: string }> = {
  ok: { tone: "success", icon: "check_circle", label: "正常" },
  warn: { tone: "warning", icon: "warning", label: "注意" },
  issue: { tone: "danger", icon: "error", label: "异常" },
};

export function HealthCard(props: { instanceId: string; scrollKey: string }) {
  const health = useInstanceHealth(() => props.instanceId);
  const repair = useRepairInstance(() => props.instanceId);
  const report = () => health.data;

  const overall = () => report()?.overall ?? "healthy";
  const tone = (): BadgeTone => (overall() === "healthy" ? "success" : overall() === "not_installed" ? "neutral" : "warning");
  const title = () =>
    overall() === "healthy" ? "实例状态健康" : overall() === "not_installed" ? "尚未安装" : "发现需要处理的问题";

  return (
    <section class="fk-card health-card" id={props.scrollKey} aria-label="实例健康状态" data-busy={health.isFetching || undefined}>
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="health_and_safety" size={16} /></span>
        <h2>实例健康状态</h2>
        <span class="health-card__time">
          {report() ? `最后检查 ${new Date(report()!.at).toLocaleTimeString("zh-CN")}` : health.isError ? "" : "正在检查…"}
        </span>
        <Tip label="重新检查">
          <IconButton label="重新检查健康状态" size="sm" disabled={health.isFetching} onClick={() => void health.refetch()}>
            <AppIcon name="sync" size={15} />
          </IconButton>
        </Tip>
      </header>

      <Show when={health.isLoading}>
        <div class="health-card__loading" aria-busy="true">
          <Skeleton width={26} height={26} radius={6} />
          <div><Skeleton width="28%" height={12} radius={4} /><Skeleton width="44%" height={10} radius={4} /></div>
        </div>
        <div class="health-list" aria-hidden="true">
          <For each={["52%", "38%", "60%", "44%"]}>
            {(width) => <div class="health-row"><Skeleton width={14} height={14} radius={7} /><Skeleton width={72} height={10} radius={4} /><Skeleton width={width} height={10} radius={4} /></div>}
          </For>
        </div>
      </Show>

      <Show when={health.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void health.refetch()} title="无法读取健康状态" />}
      </Show>

      <Show when={report()}>
        {(r) => (
          <>
            <div class="health-summary">
              <span class="health-summary__mark" data-tone={tone()}><AppIcon name={overall() === "healthy" ? "check" : overall() === "not_installed" ? "info" : "warning"} size={20} /></span>
              <div class="health-summary__text">
                <strong>{title()}</strong>
                <span>{r().categories.filter((c) => c.status !== "ok").length} 项需要注意 · {r().categories.length} 项检查</span>
              </div>
              <div class="health-summary__stats">
                <span><b>{r().mods.total}</b> Mods{r().mods.disabled > 0 ? ` · ${r().mods.disabled} 停用` : ""}</span>
                <span><b>{r().saves.count}</b> 存档 · {fmtBytes(r().saves.sizeBytes)}</span>
                <Show when={r().corruptFiles.length > 0}>
                  <span class="danger-text"><b>{r().corruptFiles.length}</b> 异常文件</span>
                </Show>
              </div>
            </div>

            <div class="health-list">
              <For each={r().categories}>
                {(category) => {
                  const meta = STATUS_META[category.status];
                  return (
                    <div class="health-row" data-status={category.status}>
                      <span class="health-row__icon"><AppIcon name={meta.icon} size={14} /></span>
                      <span class="health-row__label">{category.label}</span>
                      <span class="health-row__message" title={category.message}>{category.message}</span>
                      <Badge size="sm" tone={meta.tone}>{meta.label}</Badge>
                    </div>
                  );
                }}
              </For>
            </div>

            <Show when={r().corruptFiles.length > 0}>
              <div class="health-corrupt">
                <span class="health-corrupt__title">异常文件</span>
                <div class="health-corrupt__list">
                  <For each={r().corruptFiles}>
                    {(file) => <code>{file.reason} · {file.file}</code>}
                  </For>
                </div>
              </div>
            </Show>

            <Show when={overall() !== "healthy" && overall() !== "not_installed"}>
              <div class="health-actions">
                <Button
                  size="sm"
                  variant="primary"
                  icon={<AppIcon name="build" size={14} />}
                  loading={repair.isPending}
                  onClick={() =>
                    repair.mutate(undefined, {
                      onSuccess: () => {
                        toast.success("修复完成");
                        void health.refetch();
                      },
                      onError: (err) => toast.error(err instanceof Error ? err.message : "修复失败"),
                    })
                  }
                >
                  一键修复
                </Button>
              </div>
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
