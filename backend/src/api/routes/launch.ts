import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";
import { launchRequestSchema, listSessionsQuerySchema } from "../schemas/index.js";
import { NotFoundError, ValidationError } from "../../errors/index.js";
import { parseBody, parseQuery } from "./health.js";

const sessionActionSchema = z.object({
  sessionId: z.string().min(1),
});

export async function launchRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  /** POST /api/v1/launch — build & spawn Minecraft */
  app.post("/api/v1/launch", async (req, reply) => {
    const body = parseBody(launchRequestSchema, req.body);
    const result = await c.launch.launch({
      instanceId: body.instanceId,
      accountId: body.accountId,
      ...(body.dryRun !== undefined ? { dryRun: body.dryRun } : {}),
      ...(body.quickPlay !== undefined ? { quickPlay: body.quickPlay } : {}),
    });
    return ok(reply, result);
  });

  /** POST /api/v1/launch/preview — dry run only (no process spawned) */
  app.post("/api/v1/launch/preview", async (req, reply) => {
    const body = parseBody(launchRequestSchema, req.body);
    const result = await c.launch.launch({
      instanceId: body.instanceId,
      accountId: body.accountId,
      dryRun: true,
      ...(body.quickPlay !== undefined ? { quickPlay: body.quickPlay } : {}),
    });
    return ok(reply, result);
  });

  /** GET /api/v1/launch/profile?instanceId=&accountId= — structured launch profile */
  app.get("/api/v1/launch/profile", async (req, reply) => {
    const q = req.query as { instanceId?: string; accountId?: string };
    if (typeof q.instanceId !== "string" || typeof q.accountId !== "string") {
      throw new ValidationError("instanceId and accountId are required query params");
    }
    const result = await c.launch.launch({
      instanceId: q.instanceId,
      accountId: q.accountId,
      dryRun: true,
    });
    return ok(reply, { profile: result.profile, compatibility: result.compatibility, removedJvmArgs: result.removedJvmArgs });
  });

  /** GET /api/v1/launch/sessions?live=1&limit= — live processes or persisted history */
  app.get("/api/v1/launch/sessions", async (req, reply) => {
    const q = parseQuery(listSessionsQuerySchema, req.query ?? {});
    if (q.live === "1" || q.live === "true") {
      return ok(reply, { live: true, sessions: c.launch.listSessions() });
    }
    return ok(reply, { live: false, sessions: await c.launch.recentSessions(q.limit ?? 20) });
  });

  /** GET /api/v1/launch/sessions/:sessionId/incident — Process-Supervisor diagnosis */
  app.get("/api/v1/launch/playtime", async (_req, reply) => {
    return ok(reply, await c.launch.playtimeStats());
  });

  app.get("/api/v1/launch/sessions/:sessionId/incident", async (req, reply) => {
    const params = parseBody(sessionActionSchema, req.params);
    const proc = c.processes.get(params.sessionId);
    if (!proc) throw new NotFoundError("Launch session", params.sessionId);
    const report = proc.crashReportPath;
    let reportContent: string | null = null;
    if (report) {
      try {
        reportContent = await import("node:fs/promises").then((fs) => fs.readFile(report, "utf8"));
      } catch {
        reportContent = null;
      }
    }
    return ok(reply, {
      status: proc.status,
      exitCode: proc.exitCode,
      crashReason: proc.crashReason,
      diagnosis: proc.diagnosis ?? null,
      crashReportPath: report,
      crashReport: reportContent,
    });
  });

  /** POST /api/v1/launch/sessions/:sessionId/stop */
  app.post("/api/v1/launch/sessions/:sessionId/stop", async (req, reply) => {
    const params = parseBody(sessionActionSchema, req.params);
    const proc = c.processes.get(params.sessionId);
    if (!proc) return ok(reply, { stopped: false });
    return ok(reply, { stopped: c.processes.stop(params.sessionId) });
  });

  /** POST /api/v1/launch/sessions/:sessionId/kill */
  app.post("/api/v1/launch/sessions/:sessionId/kill", async (req, reply) => {
    const params = parseBody(sessionActionSchema, req.params);
    const proc = c.processes.get(params.sessionId);
    if (!proc) return ok(reply, { killed: false });
    return ok(reply, { killed: c.processes.kill(params.sessionId) });
  });
}
