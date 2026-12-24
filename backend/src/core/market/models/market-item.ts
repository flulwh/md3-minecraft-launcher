/** Uniform content taxonomy across all market providers. */
export const MARKET_CONTENT_TYPES = ["mod", "modpack", "resourcepack", "shader", "datapack", "world"] as const;

export type MarketContentType = (typeof MARKET_CONTENT_TYPES)[number];

export type MarketProviderId = "modrinth" | "curseforge";

/** Lightweight project card used by search results and home feeds. */
export interface MarketItemSummary {
  /** provider-internal id */
  id: string;
  provider: MarketProviderId;
  name: string;
  type: MarketContentType;
  slug: string | null;
  description: string | null;
  author: string | null;
  iconUrl: string | null;
  website: string | null;
  downloads: number;
  /** Provider tags/categories used to derive shader compatibility badges. */
  categories?: string[];
}