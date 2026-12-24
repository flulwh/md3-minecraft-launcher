import type { FastifyInstance } from "fastify";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";

export async function updateRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  /** GET /api/v1/app/update-check — compare the running version with the latest upstream release. */
  app.get("/api/v1/app/update-check", async (req, reply) => {
    const force = req.query && (req.query as Record<string, unknown>).force === "1";
    const result = await c.updateCheck.check(force === true);
    return ok(reply, result);
  });
}
