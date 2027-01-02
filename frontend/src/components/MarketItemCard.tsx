import { For, Show, createSignal } from "solid-js";
import { A } from "@solidjs/router";
import type { MarketItemSummary } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { Badge, type BadgeTone } from "../fabrickit";
import { workspaceStore } from "../stores/workspaceStore";
import { toast } from "../stores/toastStore";

const TYPE_LABELS: Record<string, string> = {
  mod: "Mod",
  modpack: "整合包",
  resourcepack: "资源包",
  shader: "光影",
  datapack: "数据包",
  world: "存档",
};

const TYPE_TONES: Record<string, BadgeTone> = {
  mod: "neutral",
  modpack: "accent",
  resourcepack: "outline",
  shader: "outline",
  datapack: "neutral",
  world: "accent",
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

const compact = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });

/** A market tile that stays legible with or without a project icon. */
export function MarketItemCard(props: { item: MarketItemSummary; compact?: boolean; context?: string; hideType?: boolean }) {
  const [failed, setFailed] = createSignal(false);
  const [loaded, setLoaded] = createSignal(false);
  const favorite = workspaceStore((state) => state.marketFavorites.some((item) => item.id === props.item.id && item.provider === props.item.provider));
  return (
    <A
      class="market-card fk-card"
      href={`/marketplace/item/${encodeURIComponent(props.item.id)}?from=${encodeURIComponent(props.context ?? props.item.type)}${props.item.provider !== "modrinth" ? `&provider=${props.item.provider}` : ""}`}
      data-compact={props.compact || undefined}
      data-favorite={favorite() || undefined}
    >
      <button
        type="button"
        class="market-card__star"
        data-active={favorite() || undefined}
        aria-label={favorite() ? `取消收藏 ${props.item.name}` : `收藏 ${props.item.name}`}
        aria-pressed={favorite()}
        title={favorite() ? "取消收藏" : "收藏到工作室"}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const wasFavorite = favorite();
          workspaceStore.getState().toggleMarketFavorite(props.item);
          toast.success(wasFavorite ? "已取消收藏" : "已加入收藏");
        }}
      >
        <AppIcon name="star" size={14} filled={favorite()} />
      </button>
      <div class="market-card__icon">
        <Show
          when={props.item.iconUrl && !failed()}
          fallback={<span class="market-card__fallback">{[...props.item.name][0] ?? "M"}</span>}
        >
          <img
            src={props.item.iconUrl!}
            alt=""
            loading="lazy"
            decoding="async"
            data-loaded={loaded() || undefined}
            ref={(img) => queueMicrotask(() => { if (img.complete && img.naturalWidth > 0) setLoaded(true); })}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        </Show>
      </div>
      <div class="market-card__body">
        <div class="market-card__title">
          <h3 title={props.item.name}>{props.item.name}</h3>
          <Show when={!props.hideType}><Badge size="sm" tone={TYPE_TONES[props.item.type] ?? "neutral"}>{typeLabel(props.item.type)}</Badge></Show>
        </div>
        <p class="market-card__desc">{props.item.description || "暂无简介"}</p>
        <div class="market-card__meta">
          <span class="market-card__stat"><AppIcon name="download" size={12} />{compact.format(props.item.downloads)}</span>
          <Show when={props.item.author}>
            <span class="market-card__author">{props.item.author}</span>
          </Show>
          <span class="market-card__open" aria-hidden="true"><AppIcon name="arrow_forward" size={13} /></span>
        </div>
      </div>
    </A>
  );
}

export function MarketItemSkeleton() {
  return (
    <div class="market-card fk-card market-card--loading" aria-hidden="true">
      <span class="fk-skeleton market-card__icon" />
      <div class="market-card__body">
        <span class="fk-skeleton" style={{ width: "46%", height: "12px" }} />
        <span class="fk-skeleton" style={{ width: "100%", height: "10px" }} />
        <span class="fk-skeleton" style={{ width: "72%", height: "10px" }} />
        <span class="fk-skeleton" style={{ width: "32%", height: "9px" }} />
      </div>
    </div>
  );
}

const SKELETON_SLOTS = [0, 1, 2, 3, 4, 5];

/** Placeholder grid confined to the results area. */
export function MarketGridSkeleton(props: { label?: string; results?: boolean }) {
  return (
    <div class={props.results === false ? "market-grid" : "market-grid market-grid--results"} aria-busy="true" aria-label={props.label}>
      <For each={SKELETON_SLOTS}>{() => <MarketItemSkeleton />}</For>
    </div>
  );
}
