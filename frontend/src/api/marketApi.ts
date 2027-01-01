import { http } from "./http";
import type {
  MarketContentType,
  MarketHome,
  MarketItemSummary,
  MarketProviderId,
  MarketSearchResult,
  MarketShaderLoader,
  MarketSortIndex,
  MarketVersion,
  MarketWorld,
  ModpackInstallResult,
} from "./types";

export interface MarketInstallResult {
  instanceId: string;
  projectId: string;
  projectName: string;
  type: MarketContentType;
  kind: "mod" | "resourcepack" | "shaderpack" | "datapack" | "world";
  fileName: string;
  versionName: string;
  installed: string[];
}

export interface MarketInstalledEntry {
  projectId: string;
  provider: MarketProviderId;
  name: string;
  type: string;
  versionName: string;
  fileUrl: string;
  fileName: string;
  enabled: boolean;
  installedAt: string;
}

export interface MarketUpdateEntry {
  projectId: string;
  provider: MarketProviderId;
  name: string;
  type: string;
  fileName: string;
  versionId: string;
  currentVersionName: string;
  latestVersionId: string;
  latestVersionName: string;
}

export interface MarketSearchParams {
  q: string;
  provider?: MarketProviderId;
  type?: MarketContentType;
  loader?: string;
  mcVersion?: string;
  categories?: string[];
  index?: MarketSortIndex;
  offset?: number;
  limit?: number;
  shaderLoader?: MarketShaderLoader;
}

export interface MarketHomeParams {
  /** Omit to get a mixed feed across all supported resource types. */
  provider?: MarketProviderId;
  type?: MarketContentType;
  mcVersion?: string;
  loader?: string;
  categories?: string[];
  shaderLoader?: MarketShaderLoader;
}

function joinList(values?: string[]): string | undefined {
  return values && values.length > 0 ? values.join(",") : undefined;
}

function query(params: object): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "" && v !== "*") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const marketApi = {
  home: (params?: MarketHomeParams, provider: MarketProviderId = "modrinth"): Promise<MarketHome> =>
    http.get(`/api/v2/market/home${query({ provider: params?.provider ?? provider, type: params?.type, mcVersion: params?.mcVersion, loader: params?.loader, categories: joinList(params?.categories), shaderLoader: params?.shaderLoader })}`),
  search: (params: MarketSearchParams): Promise<MarketSearchResult> =>
    http.get(`/api/v2/market/search${query({ ...params, categories: joinList(params.categories) })}`),
  item: (
    id: string,
    provider: MarketProviderId = "modrinth",
    type?: MarketContentType,
  ): Promise<MarketItemSummary> =>
    http.get(`/api/v2/market/item/${encodeURIComponent(id)}${query({ provider, type })}`),
  versions: (id: string, provider: MarketProviderId = "modrinth"): Promise<MarketVersion[]> =>
    http.get(`/api/v2/market/item/${encodeURIComponent(id)}/versions${query({ provider })}`),
  providers: (): Promise<MarketProviderId[]> => http.get("/api/v2/market/providers"),
  install: (input: {
    instanceId: string;
    provider: MarketProviderId;
    projectId: string;
    versionId: string;
    worldName?: string;
  }): Promise<MarketInstallResult> => http.post("/api/v2/market/install", input),
  installModpack: (input: {
    provider: MarketProviderId;
    projectId: string;
    versionId: string;
    name?: string;
  }): Promise<ModpackInstallResult> => http.post("/api/v2/market/install-modpack", input),
  worlds: (instanceId: string): Promise<MarketWorld[]> =>
    http.get(`/api/v2/instances/${encodeURIComponent(instanceId)}/worlds`),
  deleteWorld: (instanceId: string, name: string): Promise<{ deleted: string }> =>
    http.del(`/api/v2/instances/${encodeURIComponent(instanceId)}/worlds/${encodeURIComponent(name)}`),
  renameWorld: (instanceId: string, name: string, newName: string): Promise<MarketWorld> =>
    http.post(`/api/v2/instances/${encodeURIComponent(instanceId)}/worlds/${encodeURIComponent(name)}/rename`, { newName }),
  exportWorld: (instanceId: string, name: string): Promise<{ fileName: string; path: string; sizeBytes: number }> =>
    http.post(`/api/v2/instances/${encodeURIComponent(instanceId)}/worlds/${encodeURIComponent(name)}/export`),
  importWorld: (instanceId: string, file: File): Promise<{ name: string }> => {
    const body = new FormData();
    body.append("file", file, file.name);
    return http.upload(`/api/v2/instances/${encodeURIComponent(instanceId)}/worlds/import`, body);
  },
  uninstall: (input: {
    instanceId: string;
    provider: MarketProviderId;
    projectId: string;
  }): Promise<{ removed: string[] }> => http.post("/api/v2/market/uninstall", input),
  installed: (instanceId: string): Promise<MarketInstalledEntry[]> =>
    http.get(`/api/v2/instances/${encodeURIComponent(instanceId)}/market-installed`),
  updates: (instanceId: string): Promise<MarketUpdateEntry[]> =>
    http.get(`/api/v2/instances/${encodeURIComponent(instanceId)}/market-updates`),
  applyUpdates: (instanceId: string, projectIds?: string[]): Promise<{ updated: string[]; failed: Array<{ projectId: string; name: string; error: string }> }> =>
    http.post(`/api/v2/instances/${encodeURIComponent(instanceId)}/market-updates/apply`, projectIds ? { projectIds } : {}),
};
