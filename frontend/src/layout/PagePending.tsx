import { For, type JSX } from "solid-js";
import { MorphLoader } from "../components/MorphLoader";
import { Skeleton } from "../fabrickit";

/** First-visit placeholder while a lazy route chunk is loading. */
export function PagePending(): JSX.Element {
  return (
    <div class="page-pending" aria-busy="true" aria-label="正在载入页面">
      <div class="page-pending__mark">
        <MorphLoader label="正在载入页面" />
      </div>
      <div class="page-pending__head">
        <Skeleton width="18%" height={12} radius={8} />
        <Skeleton width="42%" height={28} radius={10} />
        <Skeleton width="64%" height={14} radius={8} />
      </div>
      <div class="page-pending__grid">
        <For each={[0, 1, 2]}>{() => (
          <div class="fk-card page-pending__card">
            <Skeleton width="36%" height={14} />
            <Skeleton width="100%" height={12} />
            <Skeleton width="78%" height={12} />
          </div>
        )}</For>
      </div>
    </div>
  );
}
