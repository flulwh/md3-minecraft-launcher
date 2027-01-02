import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import websocket from "@fastify/websocket";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import { ZodError } from "zod";
import WebSocket from "ws";
import { AppContainer } from "./container.js";
import { AppError } from "./errors/index.js";
import type { ApiEnvelope, ApiErrorEnvelope } from "./api/respond.js";
import {
  API_TOKEN_HEADER,
  createApiTokenVerifier,
  extractApiToken,
  loadOrCreateApiToken,
  sanitizeUrlForLog,
} from "./services/api-token.js";

import { healthRoutes } from "./api/routes/health.js";
import { authRoutes } from "./api/routes/auth.js";
import { versionRoutes } from "./api/routes/versions.js";
import { instanceRoutes } from "./api/routes/instances.js";
import { downloadRoutes } from "./api/routes/downloads.js";
import { javaRoutes } from "./api/routes/java.js";
import { loaderRoutes } from "./api/routes/loaders.js";
import { launchRoutes } from "./api/routes/launch.js";
import { settingsRoutes } from "./api/routes/settings.js";
import { logsRoutes } from "./api/routes/logs.js";
import { contentRoutes } from "./api/routes/content.js";
import { marketRoutes } from "./api/routes/market.js";
import { updateRoutes } from "./api/routes/update.js";
import { serverRoutes } from "./api/routes/servers.js";
import { newsRoutes } from "./api/routes/news.js";
import { toolkitRoutes } from "./api/routes/toolkit.js";
import { terracottaRoutes } from "./api/routes/terracotta.js";

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: string;
  }
}

/**
 * Extracts the path portion of a request target, accepting origin-form
 * ("/api/x"), absolute-form ("http://host/api/x") and stripping the query.
 */
function extractRequestPath(rawUrl: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl)) {
    try {
      return new URL(rawUrl).pathname;
    } catch {
      return rawUrl;
    }
  }
  const queryIndex = rawUrl.indexOf("?");
  return queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
}

export async function buildApp(c: AppContainer, preparedToken?: string): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  const allowedOrigins = (c.config.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  // Local API auth token: LAUNCHER_API_TOKEN env override or the persisted
  // <dataDir>/.api-token file (generated on first start). Never logged here.
  const verifyToken = createApiTokenVerifier(preparedToken ?? loadOrCreateApiToken(c.config).token);

  // MUST be awaited: the CORS hook must be registered before the auth hook so
  // preflight OPTIONS requests are answered by @fastify/cors without a token.
  // Queued registrations run in order; one await covers all three.
  void app.register(cors, {
    // Allow-list only: never reflect arbitrary Origins (blocks drive-by access
    // to the local API from malicious web pages). "null" (file:// pages) is
    // intentionally excluded; the packaged Electron shell reaches the API
    // through its main-process bridge. Non-browser clients without an Origin
    // header (curl, scripts) still pass.
    origin: (origin, cb) => {
      cb(null, !origin || allowedOrigins.includes(origin));
    },
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization", API_TOKEN_HEADER],
  });

  // MUST be awaited so its `onRoute` hook is active before `/ws` is registered,
  // otherwise `/ws` is treated as a plain HTTP route and the handler receives
  // (request, reply) instead of (socket, request).
  void app.register(websocket, {
    options: { maxPayload: 1024 * 1024 },
  });

  // Local file import (drag-and-drop) for instance content. Body parts are
  // streamed to disk rather than buffered, so the server bodyLimit is not hit.
  await app.register(multipart, {
    limits: { fileSize: 512 * 1024 * 1024, files: 1 },
  });

  // ---- Local API authentication
  // Every /api/** route and the /ws handshake must present the per-install API
  // token (Authorization: Bearer, x-launcher-token header, or ?token= for the
  // WebSocket upgrade). Exemptions: the unauthenticated health probe used by
  // run.ps1 (GET /api/v1/health) and CORS preflight OPTIONS requests, which
  // browsers send without credentials. Rejection uses the standard error
  // envelope; tokens are never written to logs.
  app.addHook("onRequest", async (req, reply) => {
    const method = req.method.toUpperCase();
    if (method === "OPTIONS") return;

    const rawUrl = req.raw.url ?? req.url;
    const requestPath = extractRequestPath(rawUrl);
    // Fastify/find-my-way percent-decodes path segments before matching routes,
    // so "/%61pi/v1/settings" reaches the same handler as "/api/v1/settings".
    // Also handles absolute-form request targets ("http://host/api/...").
    let pathname = requestPath;
    try {
      if (requestPath.includes("%")) pathname = decodeURIComponent(requestPath);
    } catch {
      /* malformed escape: keep raw path (no matching route can be reached) */
    }
    const matchedRoute = req.routeOptions?.url ?? "";
    const isApi =
      pathname === "/api" ||
      pathname.startsWith("/api/") ||
      matchedRoute === "/api" ||
      matchedRoute.startsWith("/api/");
    const isWs = pathname === "/ws" || matchedRoute === "/ws";
    if (!isApi && !isWs) return;
    // Exact health probe only; encoded/absolute variants normalize to the same pathname.
    if (method === "GET" && (pathname === "/api/v1/health" || matchedRoute === "/api/v1/health")) return;

    const candidate = extractApiToken(
      req.headers as Record<string, string | string[] | undefined>,
      rawUrl,
      isWs,
    );
    if (!verifyToken(candidate)) {
      c.logger.warn(
        { method, url: sanitizeUrlForLog(rawUrl) },
        "rejected unauthenticated API request",
      );
      return reply.code(401).send({
        success: false,
        error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" },
      } satisfies ApiErrorEnvelope);
    }
  });

  // ---- WebSocket gateway
  app.get("/ws", { websocket: true }, (socket: WebSocket, req) => {
    try {
      c.ws.register(socket);
    } catch (err) {
      c.logger.error({ err, url: sanitizeUrlForLog(req.url) }, "websocket handler error");
      throw err;
    }
  });

  // ---- REST routes
  void healthRoutes(app, c);
  void authRoutes(app, c);
  void versionRoutes(app, c);
  void instanceRoutes(app, c);
  void downloadRoutes(app, c);
  void javaRoutes(app, c);
  void loaderRoutes(app, c);
  void launchRoutes(app, c);
  void settingsRoutes(app, c);
  void logsRoutes(app, c);
  void contentRoutes(app, c);
  void marketRoutes(app, c);
  void updateRoutes(app, c);
  void serverRoutes(app, c);
  void newsRoutes(app, c);
  void toolkitRoutes(app, c);
  void terracottaRoutes(app, c);

  // ---- structured error mapping (no stack traces in production)
  app.setErrorHandler((error: Error & Record<string, unknown>, req: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof AppError) {
      return reply.code(error.httpStatus).send({
        success: false,
        error: error.toJSON(),
      } satisfies ApiErrorEnvelope);
    }
    if (error instanceof ZodError) {
      return reply.code(400).send({
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: { issues: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) },
        },
      } satisfies ApiErrorEnvelope);
    }

    // fastify's own validation / 404 handling
    const statusCode = typeof error.statusCode === "number" ? error.statusCode : 500;
    if (statusCode < 500) {
      return reply.code(statusCode).send({
        success: false,
        error: { code: "REQUEST_ERROR", message: error.message },
      } satisfies ApiErrorEnvelope);
    }

    c.logger.error({ err: error, url: sanitizeUrlForLog(req.url) }, "unhandled request error");
    return reply.code(500).send({
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: c.config.isProd ? "Internal server error" : error.message,
      },
    } satisfies ApiErrorEnvelope);
  });

  app.setNotFoundHandler((_req, reply) => {
    return reply.code(404).send({
      success: false,
      error: { code: "NOT_FOUND", message: "Route not found" },
    } satisfies ApiErrorEnvelope);
  });

  app.addHook("onClose", async () => {
    c.downloadManager.shutdown();
    c.processes.shutdownAll();
    await c.db.disconnect();
  });

  return app;
}
