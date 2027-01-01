import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppContainer } from "../../container.js";
import { ok } from "../respond.js";
import { parseBody } from "./health.js";
import { ValidationError } from "../../errors/index.js";
import type { JavaRuntime } from "../../core/java/java-runtime-manager.js";
import {
  requiredMajorForVersion,
  recommendedMajorForVersion,
  checkJavaCompatibility,
} from "../../core/java/java-compatibility-engine.js";
import { parseJavaVersion } from "../../core/java/java-version-parser.js";
import { MANAGED_JAVA_MAJORS } from "../../core/java/java-provisioner.js";
import { Events } from "../../websocket/events.js";

const javaPathSchema = z.object({
  path: z.string().min(1).max(512),
});

const javaScanSchema = z.object({
  deep: z.boolean().optional(),
});

export async function javaRoutes(app: FastifyInstance, c: AppContainer): Promise<void> {
  /** GET /api/v1/java/managed — downloadable Temurin majors */
  app.get("/api/v1/java/managed", async (_req, reply) => {
    return ok(reply, c.javaProvisioner.catalog());
  });

  /** DELETE /api/v1/java/managed — remove a launcher-installed Temurin runtime */
  app.delete("/api/v1/java/managed", async (req, reply) => {
    const body = parseBody(z.object({ major: z.number().int() }), req.body);
    if (!MANAGED_JAVA_MAJORS.includes(body.major as (typeof MANAGED_JAVA_MAJORS)[number])) {
      throw new ValidationError(`不支持删除 Java ${body.major}`);
    }
    await c.javaProvisioner.remove(body.major);
    return ok(reply, { removed: true });
  });

  /** POST /api/v1/java/download — download and test a managed Temurin JRE */
  app.post("/api/v1/java/download", async (req, reply) => {
    const body = parseBody(z.object({ major: z.number().int() }), req.body);
    if (!MANAGED_JAVA_MAJORS.includes(body.major as (typeof MANAGED_JAVA_MAJORS)[number])) {
      throw new ValidationError(`不支持下载 Java ${body.major}`);
    }
    const runtime = await c.javaProvisioner.download(body.major);
    const tested = await c.java.validatePath(runtime.path);
    return ok(reply, { runtime: { ...tested, source: "managed" as const }, tested: true }, 201);
  });

  /** POST /api/v1/java/ensure — detect or download a compatible runtime for a Minecraft version */
  app.post("/api/v1/java/ensure", async (req, reply) => {
    const body = parseBody(z.object({ minecraftVersion: z.string().min(1).max(64) }), req.body);
    return ok(reply, await c.javaProvisioner.ensureForMinecraft(body.minecraftVersion));
  });

  /** GET /api/v1/java/runtimes — detected runtimes (cached scan) */
  app.get("/api/v1/java/runtimes", async (_req, reply) => {
    return ok(reply, await c.java.list());
  });

  /**
   * POST /api/v1/java/scan — force a fresh detection pass.
   * Optional `{ "deep": true }` body or `?deep=true` walks every mounted
   * drive (slow, bounded by a time budget) in addition to the fast sources.
   */
  app.post("/api/v1/java/scan", async (req, reply) => {
    const query = (req.query ?? {}) as { deep?: string | boolean };
    const queryDeep = query.deep === true || query.deep === "true" || query.deep === "1";
    const rawBody = req.body;
    const emptyBody =
      rawBody === undefined ||
      rawBody === null ||
      (typeof rawBody === "object" && !Array.isArray(rawBody) && Object.keys(rawBody).length === 0);
    const body = emptyBody ? {} : parseBody(javaScanSchema, rawBody);
    const deep = body.deep === true || queryDeep;
    const result = await c.java.scan({ deep });
    c.bus.publish(Events.JAVA_SCAN_DONE, { count: result.runtimes.length, deep });
    return ok(reply, result);
  });

  /**
   * POST /api/v1/java/validate — probe a path with `java -version` and return info.
   *
   * Design tradeoff: this endpoint (and /add below) runs a user-supplied local
   * executable via execFile with fixed args and no shell — no injection risk,
   * but it IS an "execute any local binary the user names" surface. It is kept
   * local-only (bound to 127.0.0.1) and behind the CORS allow-list; do not
   * expose it to a remote/unauth'd network without re-reviewing this tradeoff.
   */
  app.post("/api/v1/java/validate", async (req, reply) => {
    const body = parseBody(javaPathSchema, req.body);
    const rt = await c.java.validatePath(body.path);
    return ok(reply, rt);
  });

  /** POST /api/v1/java/add — validate + persist an explicit Java path */
  app.post("/api/v1/java/add", async (req, reply) => {
    const body = parseBody(javaPathSchema, req.body);
    const rt = await c.java.addExplicit(body.path);
    return ok(reply, rt, 201);
  });

  /** DELETE /api/v1/java/remove — remove a manually-added Java path */
  app.delete("/api/v1/java/remove", async (req, reply) => {
    const body = parseBody(javaPathSchema, req.body);
    await c.java.removeExplicit(body.path);
    return ok(reply, { removed: true });
  });

  /** GET /api/v1/java/recommendations?version=1.20.1 */
  app.get("/api/v1/java/recommendations", async (req, reply) => {
    const q = req.query as { version?: string };
    const version = typeof q.version === "string" ? q.version : "";
    const resolved = await c.versions.resolve(version);
    const requiredMajor =
      resolved.javaVersion?.majorVersion ??
      requiredMajorForVersion(resolved.id) ??
      c.java.fallbackMajor(resolved.id);
    const recommended = recommendedMajorForVersion(resolved.id);
    let runtimes: JavaRuntime[] = [];
    try {
      runtimes = await c.java.list();
    } catch {
      runtimes = [];
    }
    return ok(reply, {
      versionId: resolved.id,
      requiredMajorVersion: requiredMajor,
      recommendedMajorVersion: recommended,
      declaredByMetadata: resolved.javaVersion !== undefined,
      compatible: runtimes.filter((r) => r.available !== false && r.majorVersion >= requiredMajor),
    });
  });

  /** POST /api/v1/java/test — probe a path and return a full runtime report. */
  app.post("/api/v1/java/test", async (req, reply) => {
    const body = parseBody(
      z.object({ path: z.string().min(1).max(512), minecraft: z.string().optional() }),
      req.body,
    );
    const rt = await c.java.validatePath(body.path);
    const structured = rt.versionString ? parseJavaVersion(rt.versionString) : null;
    const compatibility = body.minecraft ? checkJavaCompatibility(body.minecraft, rt.majorVersion) : undefined;
    return ok(reply, { runtime: rt, structured, compatibility });
  });
}
