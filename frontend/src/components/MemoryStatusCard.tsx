import { Show } from "solid-js";
import type { SystemMemorySnapshot } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { formatMemoryMb } from "../lib/memory";

export function MemoryStatusCard(props: {
  snapshot?: SystemMemorySnapshot | undefined;
  failed?: boolean;
  auto?: boolean;
  recommendedMb?: number;
  reason?: string;
}) {
  const usedPct = () => {
    const snap = props.snapshot;
    if (!snap || snap.totalMemMb <= 0) return 0;
    return Math.min(100, Math.round((snap.usedMemMb / snap.totalMemMb) * 100));
  };

  return (
    <div class="memory-status" data-auto={props.auto || undefined} data-high={usedPct() >= 85 ? "" : undefined} data-failed={props.failed && !props.snapshot ? "" : undefined} aria-busy={!props.snapshot && !props.failed}>
      <div class="memory-status__head">
        <span class="memory-status__icon"><AppIcon name={props.failed && !props.snapshot ? "warning" : "memory"} size={16} /></span>
        <div>
          <strong>本机内存</strong>
          <small>
            <Show when={props.snapshot} fallback={props.failed ? "暂时无法读取本机内存，稍后自动重试" : "正在读取本机内存…"}>
              {(snap) => `总计 ${formatMemoryMb(snap().totalMemMb)} · 可用 ${formatMemoryMb(snap().freeMemMb)}`}
            </Show>
          </small>
        </div>
      </div>
      <Show
        when={props.snapshot}
        fallback={
          <Show when={!props.failed}>
            <div class="memory-status__meter memory-status__meter--loading" aria-hidden="true" />
            <span class="memory-status__legend memory-status__legend--loading" aria-hidden="true" />
          </Show>
        }
      >
        {(snap) => (
          <>
            <div class="memory-status__meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPct()} aria-label="本机内存占用">
              <span class="memory-status__fill" style={{ width: `${usedPct()}%` }} />
            </div>
            <span class="memory-status__legend">已用 {usedPct()}% · 建议堆上限 {formatMemoryMb(snap().heapCapMb)}</span>
          </>
        )}
      </Show>
      <Show when={props.recommendedMb}>
        <p class="memory-status__hint">
          自动推荐 {formatMemoryMb(props.recommendedMb!)}
          {props.reason ? ` · ${props.reason}` : ""}
        </p>
      </Show>
    </div>
  );
}
