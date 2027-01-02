import { For, Show } from "solid-js";
import { useInstance, useDeleteSummary } from "../hooks/queries";
import { fmtBytes } from "../lib/format";
import { AppIcon } from "../design-system/AppIcon";
import { Skeleton } from "../fabrickit";

/** Per-category label for the game-directory disk breakdown. */
const CATEGORY_LABELS: Record<string, string> = {
  saves: "存档",
  mods: "Mod",
  config: "配置",
  resourcepacks: "资源包",
  shaderpacks: "光影",
  screenshots: "截图",
  other: "其他",
};

export function DiskUsagePanel(props: { instanceId: string; scrollKey: string }) {
  const instance = useInstance(() => props.instanceId);
  const summary = useDeleteSummary(() => props.instanceId);
  const breakdown = () => summary.data?.breakdown ?? [];
  const total = () => summary.data?.totalSizeBytes ?? 0;
  const files = () => breakdown().reduce((sum, item) => sum + item.fileCount, 0);
  const pct = (size: number): number => (total() > 0 ? Math.min((size / total()) * 100, 100) : 0);

  return (
    <section class="fk-card disk-panel" id={props.scrollKey} aria-label="磁盘占用">
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="hard_drive" size={16} /></span>
        <h2>磁盘占用</h2>
        <span class="disk-panel__total">{summary.isPending ? "统计中…" : fmtBytes(total())}</span>
      </header>

      <Show
        when={!summary.isPending}
        fallback={
          <div class="disk-panel__loading" aria-busy="true">
            <Skeleton width="100%" height={6} radius={999} />
            <Skeleton width="62%" height={10} />
            <Skeleton width="48%" height={10} />
          </div>
        }
      >
        <Show
          when={breakdown().length > 0}
          fallback={<p class="confirm-muted disk-panel__empty">{summary.isError ? "暂时无法统计磁盘占用。" : "实例尚未产生本地文件。"}</p>}
        >
          <div class="disk-bar" aria-hidden="true">
            <For each={breakdown()}>
              {(item, index) => item.sizeBytes > 0 && (
                <span style={{ width: `${pct(item.sizeBytes)}%`, "background-color": `var(--disk-${index() % 5})` }} />
              )}
            </For>
          </div>
          <div class="disk-rows">
            <For each={breakdown()}>
              {(item, index) => (
                <div class="disk-row">
                  <span class="disk-row__swatch" style={{ "background-color": `var(--disk-${index() % 5})` }} />
                  <span class="disk-row__label">{CATEGORY_LABELS[item.name] ?? item.name}</span>
                  <span class="disk-row__files">{item.fileCount} 个文件</span>
                  <span class="disk-row__size">{fmtBytes(item.sizeBytes)}</span>
                </div>
              )}
            </For>
          </div>
          <div class="disk-foot">
            <span>{breakdown().length} 类 · {files()} 个文件</span>
            <span title={instance.data?.gameDir}>不含共享库与资源文件</span>
          </div>
        </Show>
      </Show>
    </section>
  );
}
