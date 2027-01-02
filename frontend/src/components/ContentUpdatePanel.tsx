import { For, Show, createMemo } from "solid-js";
import { A } from "@solidjs/router";
import type { ContentKind } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { useMarketApplyUpdates, useMarketUpdates } from "../hooks/queries";
import { updateKindLabel, updatesForKind } from "../lib/contentUpdates";
import { toast } from "../stores/toastStore";
import { Button, Spinner } from "../fabrickit";

export function ContentUpdatePanel(props: {
  instanceId: string;
  kind?: ContentKind;
  compact?: boolean;
}) {
  const updates = useMarketUpdates(() => props.instanceId);
  const apply = useMarketApplyUpdates();
  const pending = createMemo(() => updatesForKind(updates.isPending ? [] : updates.data ?? [], props.kind));

  const run = (projectIds?: string[]): void => {
    apply.mutate(
      { instanceId: props.instanceId, ...(projectIds ? { projectIds } : {}) },
      {
        onSuccess: (result) => {
          if (result.failed.length === 0) toast.success(result.updated.length > 0 ? `已更新 ${result.updated.length} 个项目` : "没有可更新的项目");
          else toast.error(`已更新 ${result.updated.length} 个，${result.failed.length} 个失败：${result.failed[0]!.name}`);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "更新失败"),
      },
    );
  };

  return (
    <section class="fk-card content-updates" aria-label="内容更新">
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="sync" size={16} /></span>
        <h2>内容更新</h2>
        <span class="detail-card-head__spacer" />
        <Button size="sm" variant="ghost" loading={updates.isFetching} disabled={updates.isFetching || apply.isPending} onClick={() => void updates.refetch()}>
          检查更新
        </Button>
        <Show when={pending().length > 0}>
          <Button
            size="sm"
            variant="soft"
            loading={apply.isPending}
            disabled={apply.isPending}
            onClick={() => run(pending().map((item) => item.projectId))}
          >
            更新 {pending().length} 项
          </Button>
        </Show>
      </header>
      <Show when={updates.isPending}>
        <p class="content-updates__hint instance-inline-busy" role="status"><Spinner size={12} />正在对照市场版本…</p>
      </Show>
      <Show when={updates.error}>
        <p class="content-updates__hint">这次没能检查更新。可以稍后重试，已安装的文件不会被改动。</p>
      </Show>
      <Show when={!updates.isPending && !updates.error && pending().length === 0}>
        <p class="content-updates__hint">当前没有可安装的新版本。只检查从市场装入、且兼容本实例版本和加载器的项目。</p>
      </Show>
      <Show when={pending().length > 0}>
        <ul class="content-updates__list">
          <For each={props.compact ? pending().slice(0, 4) : pending()}>
            {(item) => (
              <li>
                <div>
                  <strong>{item.name}</strong>
                  <span>{updateKindLabel(item.type)} · {item.currentVersionName} → {item.latestVersionName}</span>
                </div>
                <Button size="sm" variant="ghost" disabled={apply.isPending} onClick={() => run([item.projectId])}>更新</Button>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.compact && pending().length > 4}>
          <A class="detail-card-head__link" href={`/instances/${props.instanceId}?tab=mods`}>还有 {pending().length - 4} 项<AppIcon name="chevron_right" size={13} /></A>
        </Show>
      </Show>
    </section>
  );
}
