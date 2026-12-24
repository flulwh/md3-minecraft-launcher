import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { AppError, ValidationError } from "../src/errors/index.js";
import { marketRoutes } from "../src/api/routes/market.js";
import type { AppContainer } from "../src/container.js";
import { MARKET_CONTENT_TYPES } from "../src/core/market/models/market-item.js";
import type { MarketContentType, MarketItemSummary } from "../src/core/market/models/market-item.js";
import { ModrinthProvider } from "../src/core/market/providers/modrinth.provider.js";
import { CURSEFORGE_CLASS_IDS, CurseForgeProvider, curseForgeClassId } from "../src/core/market/providers/curseforge.provider.js";
import type { HttpClient } from "../src/infrastructure/http/http-client.js";
import { ContentManager, MARKET_INSTALLABLE_TYPES, MARKET_TYPE_TO_KIND } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";

const SUPPORTED_TYPES: MarketContentType[] = ["mod", "modpack", "resourcepack", "shader", "datapack", "world"];

function summary(type: MarketContentType, id = "project-1"): MarketItemSummary {
  return { id, provider: "modrinth", name: id, type, slug: null, description: null, author: null, iconUrl: null, website: null, downloads: 0 };
}

/** Minimal app exposing only the market routes with the production AppError mapping. */
async function marketApp() {
  const market = {
    home: vi.fn(async () => ({ featured: [], popular: [], updated: [] })),
    search: vi.fn(async () => ({ items: [], total: 0, offset: 0, limit: 20, hasMore: false })),
    project: vi.fn(async (_p: string, projectId: string, type?: MarketContentType) => summary(type ?? "mod", projectId)),
    versions: vi.fn(async () => []),
    availableProviders: vi.fn(() => ["modrinth"]),
  };
  const content = { installMarket: vi.fn(), uninstallMarket: vi.fn(async () => []), listMarket: vi.fn(async () => []), listWorlds: vi.fn(async () => []) };
  const modpacks = { install: vi.fn() };
  const app = Fastify({ logger: false });
  await marketRoutes(app, { market, content, modpacks } as unknown as AppContainer);
  app.setErrorHandler((error: Error & { httpStatus?: number }, _req, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.httpStatus).send({ success: false, error: error.toJSON() });
    }
    return reply.code(500).send({ success: false, error: { code: "INTERNAL_ERROR", message: error.message } });
  });
  return { app, market, content, modpacks };
}

describe("market content type contract", () => {
  it("includes datapacks and worlds in the shared taxonomy", () => {
    expect(MARKET_CONTENT_TYPES).toEqual(SUPPORTED_TYPES);
    expect((MARKET_CONTENT_TYPES as readonly string[]).includes("world")).toBe(true);
    expect((MARKET_CONTENT_TYPES as readonly string[]).includes("datapack")).toBe(true);
  });

  it.each(SUPPORTED_TYPES)("accepts %s on search and item routes", async (type) => {
    const { app, market } = await marketApp();
    try {
      const search = await app.inject({ method: "GET", url: `/api/v2/market/search?q=sodium&type=${type}` });
      expect(search.statusCode).toBe(200);
      expect(market.search).toHaveBeenCalledWith("modrinth", expect.objectContaining({ type }));
      expect(search.json()).toMatchObject({ success: true });

      const item = await app.inject({ method: "GET", url: `/api/v2/market/item/abc?type=${type}` });
      expect(item.statusCode).toBe(200);
      expect(market.project).toHaveBeenCalledWith("modrinth", "abc", type);
    } finally {
      await app.close();
    }
  });

  it("rejects unknown types with 400 VALIDATION_ERROR", async () => {
    const { app, market } = await marketApp();
    try {
      for (const bad of ["unknown", "mods"]) {
        const search = await app.inject({ method: "GET", url: `/api/v2/market/search?q=sodium&type=${bad}` });
        expect(search.statusCode).toBe(400);
        expect(search.json()).toMatchObject({ success: false, error: { code: "VALIDATION_ERROR" } });

        const item = await app.inject({ method: "GET", url: `/api/v2/market/item/abc?type=${bad}` });
        expect(item.statusCode).toBe(400);
        expect(item.json()).toMatchObject({ success: false, error: { code: "VALIDATION_ERROR" } });
      }
      expect(market.search).not.toHaveBeenCalled();
      expect(market.project).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("exposes provider availability, world listing and one-click modpack install", async () => {
    const { app, content, modpacks } = await marketApp();
    try {
      const providers = await app.inject({ method: "GET", url: "/api/v2/market/providers" });
      expect(providers.json()).toMatchObject({ success: true, data: ["modrinth"] });

      const worlds = await app.inject({ method: "GET", url: "/api/v2/instances/inst/worlds" });
      expect(worlds.statusCode).toBe(200);
      expect(content.listWorlds).toHaveBeenCalledWith("inst");

      modpacks.install.mockResolvedValueOnce({ instance: { id: "new" }, installStarted: true });
      const install = await app.inject({
        method: "POST", url: "/api/v2/market/install-modpack",
        payload: { provider: "curseforge", projectId: "42", versionId: "99" },
      });
      expect(install.statusCode).toBe(201);
      expect(modpacks.install).toHaveBeenCalledWith("curseforge", "42", "99", {});
    } finally {
      await app.close();
    }
  });

  it("forwards pagination, shader loader and provider parameters", async () => {
    const { app, market } = await marketApp();
    try {
      const res = await app.inject({
        method: "GET",
        url: "/api/v2/market/search?q=&type=shader&provider=curseforge&offset=20&limit=10&shaderLoader=iris",
      });
      expect(res.statusCode).toBe(200);
      expect(market.search).toHaveBeenCalledWith("curseforge", expect.objectContaining({
        type: "shader", offset: 20, limit: 10, shaderLoader: "iris",
      }));
    } finally {
      await app.close();
    }
  });
});

function recordingHttp(urls: string[]) {
  const http = {
    getJson: async (url: string) => {
      urls.push(url);
      if (url.includes("/search")) {
        const match = /project_type%3A([a-z]+)/.exec(url);
        const projectType = match?.[1] ?? "mod";
        return {
          hits: [{ project_id: "p1", slug: "p1", title: "P1", description: "d", project_type: projectType, downloads: 1, icon_url: null, author: "a" }],
          total_hits: 1,
          offset: 0,
          limit: 20,
        };
      }
      const projectType = /\/project\/([a-z]+)$/.exec(url)?.[1] ?? "mod";
      const id = projectType === "shader" ? "shader" : projectType === "resourcepack" ? "resourcepack" : projectType === "modpack" ? "modpack" : "mod";
      return { id: "p1", slug: id, title: id, description: "d", project_type: id, downloads: 1, icon_url: null, project_link: null, author: "a" };
    },
  } as unknown as HttpClient;
  return http;
}

describe("Modrinth provider type mapping", () => {
  it.each(SUPPORTED_TYPES)("maps %s to a search facet and back to a summary type", async (type) => {
    const urls: string[] = [];
    const provider = new ModrinthProvider(recordingHttp(urls), makeLogger());
    const result = await provider.search({ query: "q", type });
    if (type === "world") {
      // Modrinth has no world project type: an empty page is returned locally.
      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
      return;
    }
    expect(urls[0]).toBeDefined();
    expect(decodeURIComponent(urls[0]!)).toContain(type === "datapack" ? "project_type:mod" : `project_type:${type}`);
    expect(result.items[0]?.type).toBe(type);

    const project = await provider.getProject(type, type);
    expect(project.type).toBe(type);
  });

  it("maps Modrinth's data-pack-as-mod representation and unknown upstream types", async () => {
    const urls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        urls.push(url);
        if (url.includes("/project/dp")) {
          return { id: "dp", slug: null, title: "DP", description: "d", project_type: "mod", loaders: ["datapack"], categories: [], downloads: 1, icon_url: null, project_link: null, author: "a" };
        }
        return { id: "p1", slug: null, title: "P1", description: "d", project_type: "plugin", downloads: 1, icon_url: null, project_link: null, author: "a" };
      },
    } as unknown as HttpClient;
    const provider = new ModrinthProvider(http, makeLogger());
    expect((await provider.getProject("dp")).type).toBe("datapack");
    expect((await provider.getProject("p1")).type).toBe("mod");
  });
});

describe("CurseForge provider", () => {
  it("maps every supported type to a CurseForge class id, including worlds and data packs", () => {
    expect(CURSEFORGE_CLASS_IDS).toEqual({ mod: 6, modpack: 4471, resourcepack: 12, shader: 6552, datapack: 6945, world: 17 });
    for (const type of SUPPORTED_TYPES) {
      expect(curseForgeClassId(type)).toBe(CURSEFORGE_CLASS_IDS[type]);
      expect(CurseForgeProvider.supportsType(type)).toBe(true);
    }
  });

  it("maps search results, pagination and project details without exposing a key", async () => {
    const calls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        calls.push(url);
        if (url.includes("/mods/search")) {
          return {
            data: [{
              id: 42, name: "Create", slug: "create", summary: "Kinetics", downloadCount: 99, classId: 6,
              logo: { url: "https://cdn/icon.png" }, links: { websiteUrl: "https://cf/create" }, authors: [{ name: "simibubi" }],
            }],
            pagination: { index: 20, pageSize: 10, resultCount: 1, totalCount: 61 },
          };
        }
        return {
          data: {
            id: 42, name: "Create", slug: "create", summary: "Kinetics", downloadCount: 99, classId: 6,
            logo: { url: "https://cdn/icon.png" }, links: { websiteUrl: "https://cf/create" }, authors: [{ name: "simibubi" }],
          },
        };
      },
    } as unknown as HttpClient;
    const provider = new CurseForgeProvider(http, makeLogger(), "test-key");
    expect(provider.available).toBe(true);
    const page = await provider.search({ query: "create", type: "mod", offset: 20, limit: 10 });
    expect(page).toMatchObject({ total: 61, offset: 20, limit: 10, hasMore: true });
    expect(page.items[0]).toMatchObject({ id: "42", provider: "curseforge", name: "Create", type: "mod", author: "simibubi" });
    const detail = await provider.getProject("42");
    expect(detail.website).toBe("https://cf/create");
    expect(calls[0]).toContain("index=20");
    expect(calls[0]).toContain("pageSize=10");
  });

  it("resolves versions, download URLs, loader/hash metadata and required dependencies", async () => {
    const urls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        urls.push(url);
        if (url.includes("/files?pageSize")) {
          return { data: [{
            id: 99, modId: 42, displayName: "1.2.3", fileName: "create-1.2.3.jar", releaseType: 1,
            fileDate: "2025-01-01T00:00:00Z", fileLength: 1234, downloadUrl: null,
            gameVersions: ["1.20.1", "Forge"], sortableGameVersions: [{ gameVersionName: "1.20.1" }],
            hashes: [{ value: "sha1-value", algo: 1 }],
            dependencies: [{ modId: 77, relationType: 3 }, { modId: 78, relationType: 2 }],
          }] };
        }
        return { data: "https://edge.forgecdn.net/files/create.jar" };
      },
    } as unknown as HttpClient;
    const provider = new CurseForgeProvider(http, makeLogger(), "key");
    const versions = await provider.getVersions("42");
    expect(versions[0]).toMatchObject({
      id: "99", itemId: "42", fileName: "create-1.2.3.jar", fileUrl: "https://edge.forgecdn.net/files/create.jar",
      fileSize: 1234, hash: { algorithm: "sha1", value: "sha1-value" }, loaders: ["forge"],
    });
    expect(versions[0]!.dependencies).toEqual([{ dependencyId: "77", name: null, versionId: null, type: "required" }]);
    expect(urls.at(-1)).toContain("/mods/42/files/99/download-url");
  });

  it("resolves Iris/OptiFine and type categories through the CurseForge category API", async () => {
    const urls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        urls.push(url);
        if (url.includes("/categories")) return { data: [{ id: 501, name: "Iris", slug: "iris" }, { id: 502, name: "OptiFine", slug: "optifine" }, { id: 99, name: "Adventure", slug: "adventure" }] };
        return { data: [], pagination: { index: 0, pageSize: 20, resultCount: 0, totalCount: 0 } };
      },
    } as unknown as HttpClient;
    const provider = new CurseForgeProvider(http, makeLogger(), "key");
    await provider.search({ query: "", type: "shader", shaderLoader: "optifine" });
    await provider.search({ query: "", type: "datapack", categories: ["adventure"] });
    await provider.search({ query: "", type: "world" });
    const searchUrls = urls.filter((url) => url.includes("/mods/search"));
    expect(new URL(searchUrls[0]!).searchParams.get("categoryId")).toBe("502");
    expect(new URL(searchUrls[1]!).searchParams.get("categoryId")).toBe("99");
    expect(new URL(searchUrls[2]!).searchParams.get("classId")).toBe("17");
    // Category lookups are cached per provider instance (one list call per class).
    expect(urls.filter((url) => url.includes("/categories?gameId=432&classId=6552"))).toHaveLength(1);
    expect(urls.filter((url) => url.includes("/categories?gameId=432&classId=6945"))).toHaveLength(1);
  });

  it("is unavailable without an API key and validates unknown types first", async () => {
    const provider = new CurseForgeProvider({} as HttpClient, makeLogger());
    expect(provider.available).toBe(false);
    await expect(provider.search({ query: "q", type: "unknown" as MarketContentType })).rejects.toBeInstanceOf(ValidationError);
    let unavailable: unknown;
    try { await provider.search({ query: "q", type: "mod" }); } catch (error) { unavailable = error; }
    expect(unavailable).toBeInstanceOf(AppError);
    expect(unavailable).toMatchObject({ code: "PROVIDER_NOT_CONFIGURED", httpStatus: 501 });
  });
});

describe("content installer type mapping", () => {
  it("keeps drop-in file folders separate from world/datapack types", () => {
    expect(MARKET_TYPE_TO_KIND).toEqual({ mod: "mod", resourcepack: "resourcepack", shader: "shaderpack" });
    expect(MARKET_INSTALLABLE_TYPES).toEqual(["mod", "resourcepack", "shader"]);
    expect(Object.prototype.hasOwnProperty.call(MARKET_TYPE_TO_KIND, "world")).toBe(false);
  });

  it("routes modpacks to the dedicated instance-creating endpoint", async () => {
    const instances = { require: async () => ({ id: "instance", minecraftVersion: "1.20.1", loader: "fabric" }) };
    const market = { project: async () => summary("modpack"), versions: async () => [] };
    const manager = new ContentManager(
      makeConfig(),
      { client: {} } as never,
      instances as never,
      new EventBus(),
      makeLogger(),
      {} as never,
      market as never,
    );
    await expect(manager.installMarket("instance", "modrinth", "project-1", "v1")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      httpStatus: 400,
    });
    await expect(manager.installMarket("instance", "modrinth", "project-1", "v1")).rejects.toThrow(/modpack install endpoint/);
  });
});
