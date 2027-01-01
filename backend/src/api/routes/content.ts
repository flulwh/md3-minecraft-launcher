import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import { Readable } from "node:stream";
import { z } from "zod";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";
import { parseBody } from "./health.js";
import { ValidationError } from "../../errors/index.js";
import { ContentKind, KIND_BY_ROUTE } from "../../core/content/content-types.js";

const contentParamsSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
});

const contentFileParamsSchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  file: z.string().min(1),
});

const toggleSchema = z.object({
  enabled: z.boolean(),
});

export async function contentRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  /** GET /instances/:id/content/:kind — list content entries (mods|resourcepacks|shaderpacks) */
  app.get("/api/v1/instances/:id/content/:kind", async (req, reply) => {
    const { id, kind } = parseBody(contentParamsSchema, req.params);
    const contentKind = requireKind(kind);
    return ok(reply, await c.content.list(id, contentKind));
  });

  /** POST /instances/:id/content/:kind/:file/toggle — enable/disable an entry */
  app.post("/api/v1/instances/:id/content/:kind/:file/toggle", async (req, reply) => {
    const { id, kind, file } = parseBody(contentFileParamsSchema, req.params);
    const { enabled } = parseBody(toggleSchema, req.body);
    await c.content.setEnabled(id, requireKind(kind), file, enabled);
    return ok(reply, { toggled: file, enabled });
  });

  /** DELETE /instances/:id/content/:kind/:file — remove an entry (incl. its disabled variant) */
  app.delete("/api/v1/instances/:id/content/:kind/:file", async (req, reply) => {
    const { id, kind, file } = parseBody(contentFileParamsSchema, req.params);
    await c.content.remove(id, requireKind(kind), file);
    return ok(reply, { removed: file });
  });

  /** GET /instances/:id/content/:kind/dir — absolute content directory (for "reveal in folder") */
  app.get("/api/v1/instances/:id/content/:kind/dir", async (req, reply) => {
    const { id, kind } = parseBody(contentParamsSchema, req.params);
    return ok(reply, { dir: await c.content.reveal(id, requireKind(kind)) });
  });

  /** POST /instances/:id/content/:kind/import — upload a local file (multipart) into the folder */
  app.post("/api/v1/instances/:id/content/:kind/import", async (req, reply) => {
    const { id, kind } = parseBody(contentParamsSchema, req.params);
    const data = await req.file();
    if (!data) throw new ValidationError("No file uploaded");
    const savedName = await c.content.import(id, requireKind(kind), data.filename, data.file);
    return ok(reply, { imported: savedName });
  });

  /** GET /instances/:id/screenshots — list PNG screenshots saved by the game */
  app.get("/api/v1/instances/:id/screenshots", async (req, reply) => {
    const { id } = parseBody(contentParamsSchema.omit({ kind: true }), req.params);
    return ok(reply, await c.content.listScreenshots(id));
  });

  /** DELETE /instances/:id/screenshots/:file — remove one screenshot */
  app.delete("/api/v1/instances/:id/screenshots/:file", async (req, reply) => {
    const { id, file } = parseBody(
      contentParamsSchema.omit({ kind: true }).extend({ file: z.string().min(1) }),
      req.params,
    );
    await c.content.deleteScreenshot(id, file);
    return ok(reply, { deleted: file });
  });

  /** PATCH /instances/:id/screenshots/:file — rename one screenshot */
  app.patch("/api/v1/instances/:id/screenshots/:file", async (req, reply) => {
    const { id, file } = parseBody(
      contentParamsSchema.omit({ kind: true }).extend({ file: z.string().min(1) }),
      req.params,
    );
    const { name } = parseBody(z.object({ name: z.string().min(1).max(132) }), req.body);
    return ok(reply, await c.content.renameScreenshot(id, file, name));
  });

  /** GET /instances/:id/screenshots/:file — serve one screenshot PNG */
  app.get("/api/v1/instances/:id/screenshots/:file", async (req, reply) => {
    const { id, file } = parseBody(
      contentParamsSchema.omit({ kind: true }).extend({ file: z.string().min(1) }),
      req.params,
    );
    const path = await c.content.screenshotPath(id, file);
    return reply
      .type("image/png")
      .header("cache-control", "private, max-age=60")
      .send(Readable.toWeb(fs.createReadStream(path)) as unknown as NodeJS.ReadableStream);
  });

  /** GET /instances/:id/gamelogs — list game log files (latest.log first) */
  app.get("/api/v1/instances/:id/gamelogs", async (req, reply) => {
    const { id } = parseBody(contentParamsSchema.omit({ kind: true }), req.params);
    return ok(reply, await c.content.listGameLogs(id));
  });

  /** POST /instances/:id/gamelogs/share — upload latest.log to mclo.gs after redaction */
  app.post("/api/v1/instances/:id/gamelogs/share", async (req, reply) => {
    const { id } = parseBody(contentParamsSchema.omit({ kind: true }), req.params);
    return ok(reply, await c.content.shareLatestLog(id));
  });

  /** GET /instances/:id/gamelogs/:file — serve one game log as plain text */
  app.get("/api/v1/instances/:id/gamelogs/:file", async (req, reply) => {
    const { id, file } = parseBody(
      contentParamsSchema.omit({ kind: true }).extend({ file: z.string().min(1) }),
      req.params,
    );
    const path = await c.content.gameLogPath(id, file);
    const isGzip = file.toLowerCase().endsWith(".gz");
    return reply
      .type(isGzip ? "application/gzip" : "text/plain; charset=utf-8")
      .header("cache-control", "no-store")
      .send(Readable.toWeb(fs.createReadStream(path)) as unknown as NodeJS.ReadableStream);
  });

  const optionsSchema = z.object({
    entries: z.array(z.object({
      key: z.string().min(1).max(120),
      value: z.string().max(4096),
    })).max(5000),
  });

  /** GET /instances/:id/options — read Minecraft options.txt entries */
  app.get("/api/v1/instances/:id/options", async (req, reply) => {
    const { id } = parseBody(contentParamsSchema.omit({ kind: true }), req.params);
    return ok(reply, await c.content.readGameOptions(id));
  });

  /** PUT /instances/:id/options — replace Minecraft options.txt entries */
  app.put("/api/v1/instances/:id/options", async (req, reply) => {
    const { id } = parseBody(contentParamsSchema.omit({ kind: true }), req.params);
    const body = parseBody(optionsSchema, req.body);
    return ok(reply, await c.content.writeGameOptions(id, body.entries));
  });
}

function requireKind(segment: string): ContentKind {
  const kind = KIND_BY_ROUTE[segment];
  if (!kind) {
    const valid = Object.keys(KIND_BY_ROUTE).join(" | ");
    throw new ValidationError(`Unknown content kind '${segment}' (expected: ${valid})`);
  }
  return kind;
}
