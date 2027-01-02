import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";
import { ValidationError } from "../../errors/index.js";
import { parseBody } from "./health.js";
import type { MarketProviderId } from "../../core/market/index.js";
import { MARKET_CONTENT_TYPES } from "../../core/market/index.js";

const providerSchema = z.enum(["modrinth", "curseforge"]).default("modrinth");

/** Single source of truth for the market type query parameter. */
const contentTypeSchema = z.enum(MARKET_CONTENT_TYPES);

const shaderLoaderSchema = z.enum(["iris", "optifine"]);

const installSchema = z.object({
  instanceId: z.string().min(1),
  provider: providerSchema,
  projectId: z.string().min(1),
  versionId: z.string().min(1),
  /** Data packs install into a specific world save. */
  worldName: z.string().min(1).max(200).optional(),
  /** Lets hybrid mod/data pack projects install as a data pack. */
  type: z.enum(MARKET_CONTENT_TYPES).optional(),
});

const modpackInstallSchema = z.object({
  provider: providerSchema,
  projectId: z.string().min(1),
  versionId: z.string().min(1),
  name: z.string().min(1).max(80).optional(),
});

const uninstallSchema = z.object({
  instanceId: z.string().min(1),
  provider: providerSchema,
  projectId: z.string().min(1),
});

const searchQuerySchema = z.object({
  q: z.string().max(200).default(""),
  type: contentTypeSchema.optional(),
  loader: z.string().max(50).optional(),
  mcVersion: z.string().max(20).optional(),
  categories: z.string().max(200).optional(),
  index: z.enum(["relevance", "downloads", "updated"]).default("relevance"),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  shaderLoader: shaderLoaderSchema.optional(),
});

/** "a,b,c" → ["a","b","c"], compacting empties. */
function splitList(raw?: string): string[] | undefined {
  if (!raw) return undefined;
  const out = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return out.length > 0 ? out : undefined;
}

export async function marketRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  /** GET /api/v2/market/home — featured / popular / updated feeds (optionally scoped by type/instance) */
  app.get("/api/v2/market/home", async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const { provider, type, shaderLoader } = parseBody(
      z.object({ provider: providerSchema, type: contentTypeSchema.optional(), shaderLoader: shaderLoaderSchema.optional() }),
      { provider: query.provider ?? "modrinth", type: query.type, shaderLoader: query.shaderLoader },
    );
    const options: { type?: z.infer<typeof contentTypeSchema>; mcVersion?: string; loader?: string; categories?: string[]; shaderLoader?: z.infer<typeof shaderLoaderSchema> } = {};
    if (type) options.type = type;
    if (shaderLoader) options.shaderLoader = shaderLoader;
    if (query.mcVersion) options.mcVersion = query.mcVersion;
    if (query.loader) options.loader = query.loader;
    const homeCategories = splitList(query.categories);
    if (homeCategories) options.categories = homeCategories;
    return ok(reply, await c.market.home(provider as MarketProviderId, options));
  });

  /** GET /api/v2/market/search?q=&provider=&type=&loader=&mcVersion=&index=&offset=&limit=&shaderLoader= */
  app.get("/api/v2/market/search", async (req, reply) => {
    const raw = (req.query ?? {}) as Record<string, string | undefined>;
    const { provider } = parseBody(
      z.object({ provider: providerSchema }),
      { provider: raw.provider ?? "modrinth" },
    );
    const q = parseBody(searchQuerySchema, raw);
    return ok(
      reply,
      await c.market.search(provider as MarketProviderId, {
        query: q.q,
        ...(q.type !== undefined ? { type: q.type } : {}),
        ...(q.loader ? { loader: q.loader } : {}),
        ...(q.mcVersion ? { mcVersion: q.mcVersion } : {}),
        ...(splitList(q.categories) ? { categories: splitList(q.categories)! } : {}),
        ...(q.shaderLoader ? { shaderLoader: q.shaderLoader } : {}),
        index: q.index,
        offset: q.offset,
        limit: q.limit,
      }),
    );
  });

  /** GET /api/v2/market/item/:id — project detail */
  app.get("/api/v2/market/item/:id", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    const { provider, type } = parseBody(
      z.object({ provider: providerSchema, type: contentTypeSchema.optional() }),
      {
        provider: (req.query as { provider?: string }).provider ?? "modrinth",
        type: (req.query as { type?: string }).type,
      },
    );
    return ok(
      reply,
      await c.market.project(provider as MarketProviderId, params.id, type),
    );
  });

  /** GET /api/v2/market/item/:id/versions — all releases */
  app.get("/api/v2/market/item/:id/versions", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    const { provider } = parseBody(
      z.object({ provider: providerSchema }),
      { provider: (req.query as { provider?: string }).provider ?? "modrinth" },
    );
    return ok(reply, await c.market.versions(provider as MarketProviderId, params.id));
  });

  app.get("/api/v2/market/providers", async (_req, reply) => {
    // Capability probe: only list providers that are configured, so UIs never
    // offer a "CurseForge" option that would 501 on every request.
    return ok(reply, c.market.availableProviders());
  });

  /** POST /api/v2/market/install — download a release into an instance & track it */
  app.post("/api/v2/market/install", async (req, reply) => {
    const body = parseBody(installSchema, req.body);
    const result = await c.content.installMarket(
      body.instanceId,
      body.provider as MarketProviderId,
      body.projectId,
      body.versionId,
      { ...(body.worldName ? { worldName: body.worldName } : {}), ...(body.type ? { type: body.type } : {}) },
    );
    return ok(reply, result, 201);
  });

  /** POST /api/v2/market/install-modpack — create the instance, download files, start install. */
  app.post("/api/v2/market/install-modpack", async (req, reply) => {
    const body = parseBody(modpackInstallSchema, req.body);
    const result = await c.modpacks.install(
      body.provider as MarketProviderId,
      body.projectId,
      body.versionId,
      body.name ? { name: body.name } : {},
    );
    return ok(reply, result, 201);
  });

  /** GET /api/v2/instances/:id/worlds — destinations for data packs. */
  app.get("/api/v2/instances/:id/worlds", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    return ok(reply, await c.content.listWorlds(params.id));
  });

  /** DELETE /api/v2/instances/:id/worlds/:name — delete a world save (refused while running). */
  app.delete("/api/v2/instances/:id/worlds/:name", async (req, reply) => {
    const params = parseBody(
      z.object({ id: z.string().min(1), name: z.string().min(1) }),
      req.params,
    );
    await c.content.deleteWorld(params.id, params.name);
    return ok(reply, { deleted: params.name });
  });

  /** POST /api/v2/instances/:id/worlds/:name/rename — rename a world save. */
  app.post("/api/v2/instances/:id/worlds/:name/rename", async (req, reply) => {
    const params = parseBody(
      z.object({ id: z.string().min(1), name: z.string().min(1) }),
      req.params,
    );
    const body = parseBody(z.object({ newName: z.string().min(1).max(200) }), req.body);
    return ok(reply, await c.content.renameWorld(params.id, params.name, body.newName));
  });

  /** POST /api/v2/instances/:id/worlds/:name/export — pack one world save into a zip. */
  app.post("/api/v2/instances/:id/worlds/:name/export", async (req, reply) => {
    const params = parseBody(
      z.object({ id: z.string().min(1), name: z.string().min(1) }),
      req.params,
    );
    return ok(reply, await c.worlds.exportWorld(params.id, params.name));
  });

  /** POST /api/v2/instances/:id/worlds/import — upload a world zip into saves/. */
  app.post("/api/v2/instances/:id/worlds/import", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    const data = await req.file();
    if (!data) throw new ValidationError("未上传文件");
    const tmp = path.join(c.config.dataDir, ".imports", `${crypto.randomUUID()}${path.extname(data.filename)}`);
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    try {
      await pipeline(data.file, fs.createWriteStream(tmp, { flags: "wx" }));
      const name = await c.worlds.importWorldFrom(params.id, tmp, data.filename);
      return ok(reply, { name }, 201);
    } finally {
      await fs.promises.rm(tmp, { force: true });
    }
  });

  /** POST /api/v2/market/uninstall — remove an installed market project from an instance */
  app.post("/api/v2/market/uninstall", async (req, reply) => {
    const body = parseBody(uninstallSchema, req.body);
    const removed = await c.content.uninstallMarket(
      body.instanceId,
      body.provider as MarketProviderId,
      body.projectId,
    );
    return ok(reply, { removed });
  });

  /** GET /api/v2/instances/:id/market-installed — list marketplace content in an instance */
  app.get("/api/v2/instances/:id/market-installed", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    return ok(reply, await c.content.listMarket(params.id));
  });

  /** GET /api/v2/instances/:id/market-updates — installed projects with compatible newer releases */
  app.get("/api/v2/instances/:id/market-updates", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    return ok(reply, await c.content.checkMarketUpdates(params.id));
  });

  /** POST /api/v2/instances/:id/market-updates/apply — update pending projects, optionally a subset. */
  app.post("/api/v2/instances/:id/market-updates/apply", async (req, reply) => {
    const params = parseBody(z.object({ id: z.string().min(1) }), req.params);
    const body = parseBody(z.object({
      projectIds: z.array(z.string().min(1).max(120)).max(200).optional(),
    }), req.body ?? {});
    return ok(reply, await c.content.applyMarketUpdates(params.id, body.projectIds));
  });
}
