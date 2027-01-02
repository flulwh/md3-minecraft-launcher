import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";
import { parseBody } from "./health.js";

const runSchema = z.object({
  action: z.string().min(1).max(80),
  params: z.record(z.string(), z.unknown()).optional(),
});

export async function toolkitRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  app.get("/api/v1/toolkit/overview", async (_req, reply) => {
    return ok(reply, await c.toolkit.overview());
  });

  app.get("/api/v1/toolkit/state", async (_req, reply) => {
    return ok(reply, c.toolkit.snapshot());
  });

  app.post("/api/v1/toolkit/run", async (req, reply) => {
    const body = parseBody(runSchema, req.body ?? {});
    return ok(reply, await c.toolkit.run(body.action, body.params ?? {}));
  });
}
