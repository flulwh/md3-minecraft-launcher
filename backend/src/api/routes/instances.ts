import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pipeline } from "node:stream/promises";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";
import { createInstanceSchema, patchInstanceSchema, idParamSchema, repairSchema, backupSchema, duplicateSchema, importSourceSchema } from "../schemas/index.js";
import { parseBody } from "./health.js";
import { ValidationError, AppError } from "../../errors/index.js";
import { z } from "zod";
import { Events } from "../../websocket/events.js";
import type { InstallControlResult } from "../../installation/manager.js";
import { recommendMemoryFromSystem } from "../../core/memory/memory-recommendation.js";
import { requiredMajorForVersion } from "../../core/java/java-compatibility-engine.js";

type InstallControlAction = "pause" | "resume" | "cancel";

/**
 * Maps a failed manager control result to the API error contract: a missing
 * live session is 404 NOT_FOUND, while a session in a state that cannot honour
 * the request is 409 CONFLICT. The machine-readable reason and phase are kept
 * in `details` so clients can resync without parsing the message.
 */
function installControlError(
  action: InstallControlAction,
  instanceId: string,
  result: InstallControlResult,
): AppError {
  const details: Record<string, unknown> = { action, instanceId };
  if (result.reason !== undefined) details.reason = result.reason;
  if (result.phase !== undefined) details.phase = result.phase;
  if (result.reason === "NO_SESSION") {
    return new AppError(
      "NOT_FOUND",
      result.message ?? `Instance '${instanceId}' has no live install session`,
      404,
      details,
    );
  }
  return new AppError(
    "CONFLICT",
    result.message ?? `Install ${action} is not allowed in the current state`,
    409,
    details,
  );
}

/** Success payload: keeps the legacy flag (`paused`/`resumed`/`cancelled`) and adds the real session outcome. */
function installControlPayload(
  flag: "paused" | "resumed" | "cancelled",
  result: InstallControlResult,
): { applied: true; idempotent?: boolean; phase?: InstallControlResult["phase"]; paused?: true; resumed?: true; cancelled?: true } {
  return {
    applied: true,
    [flag]: true,
    ...(result.idempotent === true ? { idempotent: true } : {}),
    ...(result.phase !== undefined ? { phase: result.phase } : {}),
  };
}

export async function instanceRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  app.get("/api/v1/instances", async (_req, reply) => {
    return ok(reply, await c.instances.list());
  });

  /** GET /api/v1/instances/:id/memory-recommendation — heuristic heap size recommendation. */
  app.get("/api/v1/instances/:id/memory-recommendation", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const instance = await c.instances.require(params.id);
    let modCount = 0;
    try {
      modCount = (await c.content.list(params.id, "mod")).length;
    } catch {
      modCount = 0;
    }
    const recommendation = recommendMemoryFromSystem({
      minecraftVersion: instance.minecraftVersion,
      loader: instance.loader,
      modCount,
    });
    return ok(reply, recommendation);
  });

  app.post("/api/v1/instances", async (req, reply) => {
    const body = parseBody(createInstanceSchema, req.body);
    const instance = await c.instances.create(body);
    // Auto-start the install right after creation so the game is downloaded
    // without a separate manual step. The V2 session is fire-and-forget and
    // publishes progress via WebSocket; a synchronous start() failure marks the
    // row BROKEN with lastError so the UI isn't stuck in CREATED (#14).
    try {
      c.installs.start(instance.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await c.instances.setStatus(instance.id, "BROKEN", { lastError: msg });
    }
    return ok(reply, instance, 201);
  });

  /** POST /api/v1/instances/:id/plan — builds an install plan (no downloads). */
  app.post("/api/v1/instances/:id/plan", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const instance = await c.instances.get(params.id);
    return ok(reply, await c.installs.plan(instance));
  });

  /** GET /api/v1/installs/active — live (non-terminal) install sessions. */
  app.get("/api/v1/installs/active", async (_req, reply) => {
    return ok(reply, c.installs.activeSnapshots());
  });

  /** GET /api/v1/instances/:id/install — current install snapshot (or null). */
  app.get("/api/v1/instances/:id/install", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    return ok(reply, c.installs.snapshot(params.id));
  });

  /** POST /api/v1/instances/:id/install — start (or restart) the install. */
  app.post("/api/v1/instances/:id/install", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    try {
      c.installs.start(params.id);
      return ok(reply, { started: true });
    } catch (err) {
      // A 409 (INSTALL_IN_PROGRESS) just means an install is already running —
      // that's not a failure, so DON'T flip the row to BROKEN. Only genuine
      // start() failures should mark the row BROKEN with lastError so the UI
      // isn't stuck with a misleading CREATED state (#14).
      const isConflict = err instanceof AppError && err.httpStatus === 409;
      if (!isConflict) {
        const msg = err instanceof Error ? err.message : String(err);
        try {
          await c.instances.setStatus(params.id, "BROKEN", { lastError: msg });
        } catch {
          /* best effort; don't mask the original error */
        }
      }
      throw err;
    }
  });

  /** POST /api/v1/instances/:id/install/pause */
  app.post("/api/v1/instances/:id/install/pause", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const result = c.installs.pause(params.id);
    if (!result.applied) throw installControlError("pause", params.id, result);
    return ok(reply, installControlPayload("paused", result));
  });

  /** POST /api/v1/instances/:id/install/resume */
  app.post("/api/v1/instances/:id/install/resume", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const result = c.installs.resume(params.id);
    if (!result.applied) throw installControlError("resume", params.id, result);
    return ok(reply, installControlPayload("resumed", result));
  });

  /** POST /api/v1/instances/:id/install/cancel */
  app.post("/api/v1/instances/:id/install/cancel", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const result = c.installs.cancel(params.id);
    if (!result.applied) throw installControlError("cancel", params.id, result);
    return ok(reply, installControlPayload("cancelled", result));
  });

  app.get("/api/v1/instances/:id", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    return ok(reply, await c.instances.get(params.id));
  });

  app.patch("/api/v1/instances/:id", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const body = parseBody(patchInstanceSchema, req.body);
    return ok(reply, await c.instances.update(params.id, body));
  });

  app.delete("/api/v1/instances/:id", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    await c.instances.delete(params.id);
    return ok(reply, { deleted: true });
  });

  /** POST /api/v1/instances/:id/repair */
  app.post("/api/v1/instances/:id/repair", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const body = parseBody(repairSchema, req.body ?? {});
    const report = await c.repair.repair(
      params.id,
      body.deepAssets !== undefined ? { deepAssets: body.deepAssets } : {},
    );
    return ok(reply, report);
  });

  /** GET /api/v1/instances/:id/readiness — missing account, Java, install, or repair items */
  app.get("/api/v1/instances/:id/readiness", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const instance = await c.instances.get(params.id);
    const accounts = await c.auth.listAccounts();
    let runtimes: Awaited<ReturnType<typeof c.java.list>> = [];
    try { runtimes = await c.java.list(); } catch { runtimes = []; }
    const requiredMajor = requiredMajorForVersion(instance.minecraftVersion) ?? c.java.fallbackMajor(instance.minecraftVersion);
    const compatible = runtimes.filter((runtime) => runtime.available !== false && runtime.majorVersion >= requiredMajor);
    const items = [
      { id: "account", ok: accounts.length > 0, label: accounts.length > 0 ? "已有可用账户" : "还没有启动账户", action: "account" },
      { id: "java", ok: compatible.length > 0, label: compatible.length > 0 ? `已找到 Java ${requiredMajor}+` : `缺少 Java ${requiredMajor}`, action: "java" },
      { id: "install", ok: instance.status === "READY", label: instance.status === "READY" ? "实例文件已就绪" : "实例尚未安装完成", action: "install" },
    ];
    return ok(reply, {
      instanceId: instance.id,
      minecraftVersion: instance.minecraftVersion,
      requiredJava: requiredMajor,
      ready: items.every((item) => item.ok),
      items,
    });
  });

  /** GET /api/v1/instances/:id/health — read-only health report (?deep=true audits library hashes). */
  app.get("/api/v1/instances/:id/health", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const query = (req.query ?? {}) as Record<string, unknown>;
    const report = await c.health.check(params.id, { deep: query.deep === "true" || query.deep === "1" });
    return ok(reply, report);
  });

  /** GET /api/v1/instances/:id/predelete — summaries for the delete confirmation dialog. */
  app.get("/api/v1/instances/:id/predelete", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    return ok(reply, await c.health.deleteSummary(params.id));
  });

  /** POST /api/v1/instances/:id/backup — create a manual backup archive. */
  app.post("/api/v1/instances/:id/backup", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const body = parseBody(backupSchema, req.body ?? {});
    const backup = await c.backups.create(params.id, {
      ...(body.kind !== undefined ? { kind: body.kind } : {}),
      ...(body.label !== undefined ? { label: body.label } : {}),
    });
    return ok(reply, backup, 201);
  });

  /** GET /api/v1/instances/:id/backups — list backups for a live instance. */
  app.get("/api/v1/instances/:id/backups", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    return ok(reply, await c.backups.list(params.id));
  });

  /** POST /api/v1/instances/:id/backups/:backupId/restore */
  app.post("/api/v1/instances/:id/backups/:backupId/restore", async (req, reply) => {
    const params = parseBody(
      (z.object({ id: z.string().min(1), backupId: z.string().min(1) })) as unknown as z.ZodType<{ id: string; backupId: string }>,
      req.params,
    );
    return ok(reply, await c.backups.restore(params.id, params.backupId));
  });

  /** DELETE /api/v1/instances/:id/backups/:backupId */
  app.delete("/api/v1/instances/:id/backups/:backupId", async (req, reply) => {
    const params = parseBody(
      (z.object({ id: z.string().min(1), backupId: z.string().min(1) })) as unknown as z.ZodType<{ id: string; backupId: string }>,
      req.params,
    );
    await c.backups.remove(params.id, params.backupId);
    return ok(reply, { deleted: true });
  });

  /** POST /api/v1/instances/:id/duplicate — deep-copy an instance (no re-download). */
  app.post("/api/v1/instances/:id/duplicate", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const body = parseBody(duplicateSchema, req.body ?? {});
    const instance = await c.duplicates.duplicate(params.id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
    });
    return ok(reply, instance, 201);
  });

  /** POST /api/v1/instances/:id/export — write a self-contained .zip package. */
  app.post("/api/v1/instances/:id/export", async (req, reply) => {
    const params = parseBody(idParamSchema as unknown as z.ZodType<{ id: string }>, req.params);
    const body = (req.body ?? {}) as { format?: unknown };
    const format = body.format === "mrpack" ? "mrpack" : "md3";
    return ok(reply, await c.exports.exportInstance(params.id, { format }));
  });

  /** POST /api/v1/instances/import-source — import from URL, slug, or project id. */
  app.post("/api/v1/instances/import-source", async (req, reply) => {
    const body = parseBody(importSourceSchema, req.body);
    const result = await c.modpacks.importSource(body.source, body.name ? { name: body.name } : {});
    return ok(reply, result, 201);
  });

  /** POST /api/v1/instances/import — upload a MD3 `.zip`, Modrinth `.mrpack`, or CurseForge zip. */
  app.post("/api/v1/instances/import", async (req, reply) => {
    const data = await req.file();
    if (!data) throw new ValidationError("未上传文件");
    const tmp = path.join(c.config.dataDir, ".imports", `${crypto.randomUUID()}${path.extname(data.filename)}`);
    fs.mkdirSync(path.dirname(tmp), { recursive: true });
    try {
      await pipeline(data.file, fs.createWriteStream(tmp, { flags: "wx" }));
      const result = await c.imports.importFrom(tmp, data.filename, {});
      return ok(reply, result, 201);
    } finally {
      await fs.promises.rm(tmp, { force: true });
    }
  });
}
