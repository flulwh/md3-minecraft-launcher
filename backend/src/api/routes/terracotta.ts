import type { FastifyInstance, FastifyReply } from "fastify";
import type { AppContainer } from "../../container.js";
import { TerracottaService } from "../../core/terracotta/terracotta-service.js";
import { AppError, ValidationError } from "../../errors/index.js";
import { fail, ok } from "../respond.js";

async function respond(reply: FastifyReply, action: () => Promise<unknown>): Promise<FastifyReply> {
  try {
    return ok(reply, await action());
  } catch (err) {
    if (err instanceof AppError) return fail(reply, err.httpStatus, "VALIDATION_ERROR", err.message);
    return fail(reply, 502, "INTERNAL_ERROR", err instanceof Error ? err.message : "陶瓦联机操作失败");
  }
}

const services = new WeakMap<FastifyInstance, TerracottaService>();

/** Stops Terracotta without running the other close hooks. */
export async function stopTerracotta(app: FastifyInstance): Promise<void> {
  await services.get(app)?.stop();
}

export async function terracottaRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  const service = new TerracottaService(c.config.dataDir);
  services.set(app, service);
  app.addHook("onClose", () => service.stop());

  app.get("/api/v1/terracotta/status", (_req, reply) => respond(reply, () => service.status()));
  app.post("/api/v1/terracotta/prepare", (_req, reply) => respond(reply, () => service.prepare()));
  app.post("/api/v1/terracotta/idle", (_req, reply) => respond(reply, () => service.idle()));
  app.post("/api/v1/terracotta/host", (req, reply) => {
    const body = (req.body ?? {}) as { player?: unknown };
    return respond(reply, () => service.host(body.player));
  });
  app.post("/api/v1/terracotta/join", (req, reply) => {
    const body = (req.body ?? {}) as { room?: unknown; player?: unknown };
    return respond(reply, async () => {
      if (typeof body.room !== "string" || body.room.trim().length === 0) throw new ValidationError("请输入房间码");
      return service.join(body.room.slice(0, 500), body.player);
    });
  });
}
