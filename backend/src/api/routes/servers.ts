import type { FastifyInstance } from "fastify";
import { AppContainer } from "../../container.js";
import { pingServer } from "../../core/servers/server-ping.js";

const HOST_PATTERN = /^[^\s/]{1,253}$/;

export async function serverRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  app.get("/api/v1/servers/status", async (request, reply) => {
    const query = request.query as { host?: string; port?: string };
    const host = typeof query.host === "string" ? query.host.trim() : "";
    if (!host || !HOST_PATTERN.test(host)) {
      return reply.code(400).send({ success: false, error: { code: "VALIDATION_ERROR", message: "host is required" } });
    }
    const portSpecified = typeof query.port === "string" && query.port.trim().length > 0;
    const portRaw = portSpecified ? Number.parseInt(query.port ?? "", 10) : undefined;
    if (portSpecified && (!Number.isFinite(portRaw) || (portRaw ?? 0) <= 0 || (portRaw ?? 0) > 65535)) {
      return reply.code(400).send({ success: false, error: { code: "VALIDATION_ERROR", message: "port is invalid" } });
    }
    c.logger.info({ host, port: portRaw ?? null }, "server status ping");
    const status = await pingServer(host, portRaw);
    return reply.send({ success: true, data: status });
  });
}
