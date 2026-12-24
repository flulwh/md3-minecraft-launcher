import type {
  MarketContentType,
  MarketItemSummary,
  MarketProviderId,
} from "../models/market-item.js";
import type { MarketVersion } from "../models/market-version.js";

export type MarketSortIndex = "relevance" | "downloads" | "updated";
export type MarketShaderLoader = "iris" | "optifine";

export interface MarketSearchParams {
  query: string;
  type?: MarketContentType;
  loader?: string;
  mcVersion?: string;
  /** Content categories/tags, combined with OR semantics within the provider. */
  categories?: string[];
  index?: MarketSortIndex;
  /** Zero-based result offset. Providers expose total hits for pagination. */
  offset?: number;
  limit?: number;
  /** Shader-only compatibility facet: Iris or OptiFine. */
  shaderLoader?: MarketShaderLoader;
}

/** One page of search results plus the provider's total hit count. */
export interface MarketSearchResult {
  items: MarketItemSummary[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface MarketHomeOptions {
  /** Restrict every home feed to one resource type; omitted = all types. */
  type?: MarketContentType;
  mcVersion?: string;
  loader?: string;
  categories?: string[];
  shaderLoader?: MarketShaderLoader;
}

export interface MarketHome {
  featured: MarketItemSummary[];
  popular: MarketItemSummary[];
  updated: MarketItemSummary[];
}

/**
 * The single seam every market source implements. Core (search/detail/version)
 * + richer flows (install/update/uninstall) are orchestrated by MarketService,
 * so providers only ever talk to their upstream API.
 */
export interface MarketProvider {
  readonly id: MarketProviderId;
  /** False when the provider is registered but not implemented/configured. */
  readonly available: boolean;
  search(params: MarketSearchParams): Promise<MarketSearchResult>;
  getProject(id: string, type?: MarketContentType): Promise<MarketItemSummary>;
  getVersions(id: string): Promise<MarketVersion[]>;
  getVersion(id: string): Promise<MarketVersion>;
  getHome(options?: MarketHomeOptions): Promise<MarketHome>;
}