import { Logger } from "../../../config/logger.js";
import { AppError, ValidationError } from "../../../errors/index.js";
import { HttpClient } from "../../../infrastructure/http/http-client.js";
import type { MarketContentType, MarketItemSummary, MarketProviderId } from "../models/market-item.js";
import type { MarketVersion, MarketVersionDependency } from "../models/market-version.js";
import type {
  MarketHome,
  MarketHomeOptions,
  MarketProvider,
  MarketSearchParams,
  MarketSearchResult,
  MarketShaderLoader,
} from "./provider.interface.js";

const BASE = "https://api.curseforge.com/v1";
const MINECRAFT_GAME_ID = 432;

/** CurseForge Minecraft class ids, including worlds and data packs. */
export const CURSEFORGE_CLASS_IDS: Record<MarketContentType, number> = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945,
  world: 17,
};

const CLASS_TO_TYPE = new Map<number, MarketContentType>(
  Object.entries(CURSEFORGE_CLASS_IDS).map(([type, classId]) => [classId, type as MarketContentType]),
);

export function curseForgeClassId(type: MarketContentType): number {
  return CURSEFORGE_CLASS_IDS[type];
}

const LOADER_IDS: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
};

const LOADER_NAMES = new Set(Object.keys(LOADER_IDS));

const SORT_FIELDS = {
  relevance: 2,
  downloads: 6,
  updated: 3,
} as const;

interface CfPagination { index: number; pageSize: number; resultCount: number; totalCount: number }
interface CfCategory { id: number; name: string; slug: string; classId: number }
interface CfAuthor { name: string; url?: string }
interface CfLogo { url: string; thumbnailUrl?: string }
interface CfLinks { websiteUrl?: string | null }
interface CfProject {
  id: number;
  name: string;
  slug: string;
  summary: string;
  downloadCount: number;
  classId: number;
  logo?: CfLogo | null;
  links?: CfLinks;
  authors?: CfAuthor[];
  categories?: Array<{ id: number; name: string; slug: string }>;
  dateModified?: string;
  dateReleased?: string;
}
interface CfModFile {
  id: number;
  modId: number;
  displayName: string;
  fileName: string;
  releaseType: number;
  fileDate: string;
  fileLength: number;
  downloadUrl: string | null;
  gameVersions: string[];
  sortableGameVersions?: Array<{ gameVersionName: string; gameVersionTypeId?: number }>;
  hashes?: Array<{ value: string; algo: number }>;
  dependencies?: Array<{ modId: number; relationType: number }>;
}
interface CfList<T> { data: T[]; pagination?: CfPagination }
interface CfOne<T> { data: T }

/**
 * CurseForge's official API requires an application key. The provider is always
 * registered, but `available` is only true when the key is configured, so the
 * provider probe and UI never expose a source that would fail every request.
 */
export class CurseForgeProvider implements MarketProvider {
  readonly id = "curseforge" as MarketProviderId;
  readonly available: boolean;
  private readonly categoryCache = new Map<number, Promise<CfCategory[]>>();

  constructor(
    private readonly http: HttpClient,
    private readonly logger: Logger,
    private readonly apiKey?: string,
  ) {
    this.available = Boolean(apiKey && apiKey.trim());
  }

  static supportsType(type: MarketContentType): boolean {
    return Object.prototype.hasOwnProperty.call(CURSEFORGE_CLASS_IDS, type);
  }

  private headers(): Record<string, string> {
    if (!this.apiKey) {
      throw new AppError(
        "PROVIDER_NOT_CONFIGURED",
        "CurseForge requires CURSEFORGE_API_KEY; it is not enabled in this build.",
        501,
      );
    }
    return { "x-api-key": this.apiKey };
  }

  async search(params: MarketSearchParams): Promise<MarketSearchResult> {
    if (params.type !== undefined && !CurseForgeProvider.supportsType(params.type)) {
      throw new ValidationError(`Unsupported market content type '${String(params.type)}'`);
    }
    const limit = params.limit ?? 20;
    const offset = params.offset ?? 0;
    const qs = new URLSearchParams({
      gameId: String(MINECRAFT_GAME_ID),
      index: String(offset),
      pageSize: String(limit),
      sortField: String(SORT_FIELDS[params.index ?? "relevance"]),
      sortOrder: "desc",
    });
    if (params.type) qs.set("classId", String(curseForgeClassId(params.type)));
    if (params.query.trim()) qs.set("searchFilter", params.query.trim());
    if (params.mcVersion) qs.set("gameVersion", params.mcVersion);
    if (params.loader && LOADER_IDS[params.loader.toLowerCase()]) {
      qs.set("modLoaderType", String(LOADER_IDS[params.loader.toLowerCase()]));
    }
    if (params.type === "shader" && params.shaderLoader) {
      const category = await this.categoryId(params.type, params.shaderLoader);
      if (category !== null) qs.set("categoryId", String(category));
    } else if (params.categories && params.categories.length > 0) {
      const category = await this.categoryId(params.type ?? "mod", params.categories[0]!);
      if (category !== null) qs.set("categoryId", String(category));
    }
    const res = await this.http.getJson<CfList<CfProject>>(`${BASE}/mods/search?${qs.toString()}`, {
      headers: this.headers(),
    });
    const items = (res.data ?? []).map((p) => this.toSummary(p));
    const total = res.pagination?.totalCount ?? items.length;
    return { items, total, offset, limit, hasMore: offset + items.length < total };
  }

  /** Looks up a Minecraft modpack by its CurseForge slug. */
  async findBySlug(slug: string, type: MarketContentType = "modpack"): Promise<MarketItemSummary | null> {
    const qs = new URLSearchParams({
      gameId: String(MINECRAFT_GAME_ID),
      classId: String(curseForgeClassId(type)),
      slug: slug.trim(),
      pageSize: "5",
    });
    const res = await this.http.getJson<CfList<CfProject>>(`${BASE}/mods/search?${qs.toString()}`, {
      headers: this.headers(),
    });
    const match = (res.data ?? []).find((project) => project.slug.toLowerCase() === slug.trim().toLowerCase())
      ?? res.data?.[0];
    return match ? this.toSummary(match) : null;
  }

  async getProject(id: string, type?: MarketContentType): Promise<MarketItemSummary> {
    if (type !== undefined && !CurseForgeProvider.supportsType(type)) {
      throw new ValidationError(`Unsupported market content type '${String(type)}'`);
    }
    const res = await this.http.getJson<CfOne<CfProject>>(`${BASE}/mods/${encodeURIComponent(id)}`, {
      headers: this.headers(),
    });
    return this.toSummary(res.data);
  }

  async getVersions(id: string): Promise<MarketVersion[]> {
    const res = await this.http.getJson<CfList<CfModFile>>(
      `${BASE}/mods/${encodeURIComponent(id)}/files?pageSize=50&index=0`,
      { headers: this.headers() },
    );
    const files = [...(res.data ?? [])].sort((a, b) => b.fileDate.localeCompare(a.fileDate));
    const out: MarketVersion[] = [];
    for (const file of files) {
      // CurseForge hides third-party download URLs on the file object; the
      // download-url endpoint is the supported way to resolve them.
      let url = file.downloadUrl;
      if (!url) {
        try {
          const resolved = await this.http.getJson<CfOne<string>>(
            `${BASE}/mods/${encodeURIComponent(id)}/files/${file.id}/download-url`,
            { headers: this.headers() },
          );
          url = resolved.data;
        } catch (err) {
          this.logger.warn({ err, fileId: file.id }, "curseforge download url unavailable");
        }
      }
      out.push(this.toVersion(id, file, url));
    }
    return out;
  }

  async getVersion(id: string): Promise<MarketVersion> {
    const res = await this.http.getJson<CfOne<CfModFile>>(`${BASE}/mods/files/${encodeURIComponent(id)}`, {
      headers: this.headers(),
    });
    let url = res.data.downloadUrl;
    if (!url) {
      const resolved = await this.http.getJson<CfOne<string>>(
        `${BASE}/mods/${res.data.modId}/files/${res.data.id}/download-url`,
        { headers: this.headers() },
      );
      url = resolved.data;
    }
    return this.toVersion(String(res.data.modId), res.data, url);
  }

  async getHome(options?: MarketHomeOptions): Promise<MarketHome> {
    const base: MarketSearchParams = { query: "" };
    if (options?.type) base.type = options.type;
    if (options?.loader) base.loader = options.loader;
    if (options?.mcVersion) base.mcVersion = options.mcVersion;
    if (options?.categories && options.categories.length > 0) base.categories = options.categories;
    if (options?.shaderLoader) base.shaderLoader = options.shaderLoader;
    const [featured, popular, updated] = await Promise.all([
      this.search({ ...base, index: "relevance", limit: 10 }),
      this.search({ ...base, index: "downloads", limit: 10 }),
      this.search({ ...base, index: "updated", limit: 10 }),
    ]);
    return { featured: featured.items, popular: popular.items, updated: updated.items };
  }

  private toSummary(p: CfProject): MarketItemSummary {
    return {
      id: String(p.id),
      provider: this.id,
      name: p.name,
      type: CLASS_TO_TYPE.get(p.classId) ?? "mod",
      slug: p.slug || null,
      description: p.summary || null,
      author: p.authors?.[0]?.name ?? null,
      iconUrl: p.logo?.url ?? null,
      website: p.links?.websiteUrl ?? null,
      downloads: p.downloadCount ?? 0,
      categories: (p.categories ?? []).map((category) => category.slug),
    };
  }

  private toVersion(projectId: string, file: CfModFile, url: string | null): MarketVersion {
    const gameNames = (file.sortableGameVersions ?? []).map((v) => v.gameVersionName);
    const minecraftVersions = gameNames.filter((name) => /^\d+\.\d+(?:\.\d+)?$/.test(name));
    const loaders = (file.gameVersions ?? [])
      .map((name) => name.toLowerCase())
      .filter((name) => LOADER_NAMES.has(name));
    const sha1 = file.hashes?.find((hash) => hash.algo === 1)?.value;
    const dependencies: MarketVersionDependency[] = (file.dependencies ?? [])
      .filter((dep) => dep.relationType === 3)
      .map((dep) => ({
        dependencyId: String(dep.modId),
        name: null,
        versionId: null,
        type: "required" as const,
      }));
    return {
      id: String(file.id),
      provider: this.id,
      itemId: projectId,
      versionName: file.displayName || file.fileName,
      minecraftVersions: [...new Set(minecraftVersions)],
      loader: loaders[0] ?? null,
      loaders,
      fileUrl: url ?? "",
      fileName: file.fileName,
      fileSize: file.fileLength ?? 0,
      hash: sha1 ? { algorithm: "sha1", value: sha1 } : null,
      dependencies,
      releaseDate: file.fileDate ?? null,
    };
  }

  /** Resolve one of our cross-provider slugs (iris, optifine, adventure…) to a class-specific category id. */
  private async categoryId(type: MarketContentType, slug: string): Promise<number | null> {
    const classId = curseForgeClassId(type);
    let promise = this.categoryCache.get(classId);
    if (!promise) {
      promise = this.http
        .getJson<CfList<CfCategory>>(`${BASE}/categories?gameId=${MINECRAFT_GAME_ID}&classId=${classId}`, {
          headers: this.headers(),
        })
        .then((res) => res.data ?? []);
      this.categoryCache.set(classId, promise);
    }
    const categories = await promise;
    const needle = slug.toLowerCase();
    return categories.find((category) => category.slug.toLowerCase() === needle || category.name.toLowerCase() === needle)?.id ?? null;
  }
}
