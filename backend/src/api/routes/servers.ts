import type { FastifyInstance } from "fastify";
import { AppContainer } from "../../container.js";
import { pingServer } from "../../core/servers/server-ping.js";

export async function serverRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  app.get("/api/v1/servers/status", async (request, reply) => {
    const query = request.query as { host?: string; port?: string };
    const host = typeof query.host === "string" && query.host.length > 0 ? query.host : "";
    if (!host) {
      return reply.code(400).send({ success: false, error: { code: "VALIDATION_ERROR", message: "host is required" } });
    }
    const portRaw = Number.parseInt(query.port ?? "25565", 10);
    const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 25565;
    c.logger.info({ host, port }, "server status ping");
    const status = await pingServer(host, port);
    return reply.send({ success: true, data: status });
  });
}
