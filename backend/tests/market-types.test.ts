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

const SUPPORTED_TYPES: MarketContentType[] = ["mod", "modpack", "resourcepack", "shader"];

function summary(type: MarketContentType, id = "project-1"): MarketItemSummary {
  return { id, provider: "modrinth", name: id, type, slug: null, description: null, author: null, iconUrl: null, website: null, downloads: 0 };
}

/** Minimal app exposing only the market routes with the production AppError mapping. */
async function marketApp() {
  const market = {
    home: vi.fn(async () => ({ featured: [], popular: [], updated: [] })),
    search: vi.fn(async () => []),
    project: vi.fn(async (_p: string, projectId: string, type?: MarketContentType) => summary(type ?? "mod", projectId)),
    versions: vi.fn(async () => []),
    availableProviders: vi.fn(() => ["modrinth"]),
  };
  const content = { installMarket: vi.fn(), uninstallMarket: vi.fn(async () => []), listMarket: vi.fn(async () => []) };
  const app = Fastify({ logger: false });
  await marketRoutes(app, { market, content } as unknown as AppContainer);
  app.setErrorHandler((error: Error & { httpStatus?: number }, _req, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.httpStatus).send({ success: false, error: error.toJSON() });
    }
    return reply.code(500).send({ success: false, error: { code: "INTERNAL_ERROR", message: error.message } });
  });
  return { app, market, content };
}

describe("market content type contract", () => {
  it("excludes world from the shared taxonomy", () => {
    expect(MARKET_CONTENT_TYPES).toEqual(SUPPORTED_TYPES);
    expect((MARKET_CONTENT_TYPES as readonly string[]).includes("world")).toBe(false);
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

  it("rejects world and other unknown types with 400 VALIDATION_ERROR", async () => {
    const { app, market } = await marketApp();
    try {
      for (const bad of ["world", "unknown", "mods"]) {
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
  it.each(SUPPORTED_TYPES)("maps %s to a Modrinth search facet and back to a summary type", async (type) => {
    const urls: string[] = [];
    const provider = new ModrinthProvider(recordingHttp(urls), makeLogger());
    const items = await provider.search({ query: "q", type });
    expect(urls[0]).toContain(`project_type%3A${type}`);
    expect(items[0]?.type).toBe(type);

    const project = await provider.getProject(type);
    expect(project.type).toBe(type);
  });

  it("falls back to mod for an unrecognized upstream project_type", async () => {
    const urls: string[] = [];
    const http = {
      getJson: async (url: string) => {
        urls.push(url);
        return { id: "p1", slug: null, title: "P1", description: "d", project_type: "world", downloads: 1, icon_url: null, project_link: null, author: "a" };
      },
    } as unknown as HttpClient;
    const provider = new ModrinthProvider(http, makeLogger());
    const project = await provider.getProject("p1");
    expect(project.type).toBe("mod");
    expect(urls[0]).toContain("/project/p1");
  });
});

describe("CurseForge provider type mapping", () => {
  it("maps every supported type to its CurseForge class id and has no world mapping", () => {
    expect(CURSEFORGE_CLASS_IDS).toEqual({ mod: 6, modpack: 4471, resourcepack: 12, shader: 6552 });
    for (const type of SUPPORTED_TYPES) {
      expect(curseForgeClassId(type)).toBe(CURSEFORGE_CLASS_IDS[type]);
      expect(CurseForgeProvider.supportsType(type)).toBe(true);
    }
    expect(CurseForgeProvider.supportsType("world" as MarketContentType)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(CURSEFORGE_CLASS_IDS, "world")).toBe(false);
  });

  it("rejects a non-contract type with VALIDATION_ERROR and otherwise reports not configured", async () => {
    const provider = new CurseForgeProvider(makeLogger());
    await expect(provider.search({ query: "q", type: "world" as MarketContentType })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      httpStatus: 400,
    });
    await expect(provider.getProject("p1", "world" as MarketContentType)).rejects.toBeInstanceOf(ValidationError);
    // The stub throws synchronously (before returning a promise), so capture either form.
    let unavailable: unknown;
    try {
      await provider.search({ query: "q", type: "mod" });
    } catch (error) {
      unavailable = error;
    }
    expect(unavailable).toBeInstanceOf(AppError);
    expect(unavailable).toMatchObject({ code: "PROVIDER_NOT_CONFIGURED", httpStatus: 501 });
  });
});

describe("content installer type mapping", () => {
  it("maps only drop-in file types and exposes no world folder", () => {
    expect(MARKET_TYPE_TO_KIND).toEqual({ mod: "mod", resourcepack: "resourcepack", shader: "shaderpack" });
    expect(MARKET_INSTALLABLE_TYPES).toEqual(["mod", "resourcepack", "shader"]);
    expect(Object.prototype.hasOwnProperty.call(MARKET_TYPE_TO_KIND, "world")).toBe(false);
  });

  it("rejects installing a modpack with VALIDATION_ERROR", async () => {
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
    await expect(manager.installMarket("instance", "modrinth", "project-1", "v1")).rejects.toThrow(/mod\/resourcepack\/shader/);
  });
});
