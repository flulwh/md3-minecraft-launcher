import type { MarketSearchParams } from "../api/marketApi";
import type { MarketContentType, MarketItemSummary, MarketProviderId, MarketSearchResult, MarketSortIndex } from "../api/types";

export interface ChineseSearchParams {
  provider: MarketProviderId;
  mcVersion?: string;
  index: MarketSortIndex;
}

const TYPES: MarketContentType[] = ["mod", "resourcepack", "modpack"];
const QUERIES: Array<{ q: string; type: MarketContentType }> = [
  { q: "汉化", type: "mod" },
  { q: "汉化", type: "resourcepack" },
  { q: "汉化", type: "modpack" },
  { q: "chinese translation", type: "mod" },
  { q: "chinese translation", type: "resourcepack" },
  { q: "chinese translation", type: "modpack" },
  { q: "中文", type: "mod" },
  { q: "中文", type: "modpack" },
];

/** Upstream search takes one keyword and one type, so merge several searches round-robin. */
export async function searchChineseContent(
  params: ChineseSearchParams,
  search: (params: MarketSearchParams) => Promise<MarketSearchResult>,
): Promise<MarketItemSummary[]> {
  const settled = await Promise.allSettled(QUERIES.map((query) => search({
    ...query,
    provider: params.provider,
    ...(params.mcVersion ? { mcVersion: params.mcVersion } : {}),
    index: params.index,
    offset: 0,
    limit: 40,
  })));
  const lists = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value.items] : []));
  if (lists.length === 0) throw (settled[0] as PromiseRejectedResult).reason;

  const seen = new Set<string>();
  const merged: MarketItemSummary[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item || seen.has(item.id) || !TYPES.includes(item.type)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return params.index === "downloads" ? merged.sort((a, b) => b.downloads - a.downloads) : merged;
}

export function pageOf(items: MarketItemSummary[], page: number, limit: number): MarketSearchResult {
  const offset = (page - 1) * limit;
  return { items: items.slice(offset, offset + limit), total: items.length, offset, limit, hasMore: offset + limit < items.length };
}
