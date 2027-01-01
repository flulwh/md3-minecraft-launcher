import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { launchRoutes } from "../src/api/routes/launch.js";
import { createInstanceSchema, patchInstanceSchema } from "../src/api/schemas/index.js";
import { ContentManager } from "../src/core/content/content-service.js";
import { requiredMajorForVersion } from "../src/core/java/java-compatibility-engine.js";
import { LogBuffer } from "../src/core/log/log-buffer.js";
import { AppError } from "../src/errors/index.js";
import { InstallationManager } from "../src/installation/manager.js";
import { InstanceService } from "../src/services/instance-service.js";
import { LaunchService, applyQuickPlayArgs, collectUserJvmArgs } from "../src/services/launch-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("instance request schemas", () => {
  it("keeps the auto-backup switch and the pinned account", () => {
    expect(patchInstanceSchema.parse({ autoBackup: true, preferredAccountId: "acc-1" }))
      .toMatchObject({ autoBackup: true, preferredAccountId: "acc-1" });
    expect(createInstanceSchema.parse({ name: "A", minecraftVersion: "1.21", autoBackup: true }))
      .toMatchObject({ autoBackup: true });
  });

  it("accepts null to clear optional launch settings", () => {
    const patch = { javaPath: null, serverIp: null, width: null, height: null, preferredAccountId: null };
    expect(patchInstanceSchema.parse(patch)).toMatchObject(patch);
  });
});

describe("InstanceService empty values", () => {
  const row = {
    id: "inst-1", name: "A", minecraftVersion: "1.21", loader: "vanilla", loaderVersion: "", javaPath: "",
    memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: null, gameArgs: null, width: null, height: null,
    fullscreen: false, serverIp: "", autoBackup: false, tags: null, favorite: false, iconPath: null, notes: null,
    customGameDir: null, preferredAccountId: null, status: "READY", installedAt: null, lastError: null, createdAt: new Date(),
  };

  it("stores and returns null instead of an empty string", async () => {
    const update = vi.fn(async () => row);
    const db = { client: { instance: { findUnique: vi.fn(async () => row), update } } };
    const service = new InstanceService(makeConfig(), db as never, new EventBus(), makeLogger());
    const dto = await service.update("inst-1", { javaPath: "", serverIp: "", loaderVersion: "", width: null });
    expect(update).toHaveBeenCalledWith({
      where: { id: "inst-1" },
      data: { javaPath: null, serverIp: null, loaderVersion: null, width: null },
    });
    expect(dto).toMatchObject({ javaPath: null, serverIp: null, loaderVersion: null });
  });
});

describe("launch session routes", () => {
  async function makeApp() {
    const recentSessions = vi.fn(async () => []);
    const app = Fastify();
    app.setErrorHandler((err: unknown, _req: FastifyRequest, reply: FastifyReply) => {
      if (err instanceof AppError) return reply.code(err.httpStatus).send({ success: false, error: err.toJSON() });
      return reply.code(500).send({ success: false });
    });
    await launchRoutes(app as never, { launch: { recentSessions }, processes: { get: () => undefined } } as never);
    return { app, recentSessions };
  }

  it("honours the requested history limit and rejects invalid ones", async () => {
    const { app, recentSessions } = await makeApp();
    await app.inject({ method: "GET", url: "/api/v1/launch/sessions?limit=100" });
    await app.inject({ method: "GET", url: "/api/v1/launch/sessions" });
    expect(recentSessions.mock.calls).toEqual([[100], [20]]);
    const invalid = await app.inject({ method: "GET", url: "/api/v1/launch/sessions?limit=0" });
    expect(invalid.statusCode).toBe(400);
    await app.close();
  });

  it("wraps profile and incident failures in the error envelope", async () => {
    const { app } = await makeApp();
    const profile = await app.inject({ method: "GET", url: "/api/v1/launch/profile" });
    expect(profile.statusCode).toBe(400);
    expect(profile.json()).toMatchObject({ success: false, error: { code: "VALIDATION_ERROR" } });
    const incident = await app.inject({ method: "GET", url: "/api/v1/launch/sessions/none/incident" });
    expect(incident.statusCode).toBe(404);
    expect(incident.json()).toMatchObject({ success: false, error: { code: "NOT_FOUND" } });
    await app.close();
  });
});

describe("launch settings", () => {
  it("applies global JVM args before instance args and validates both", () => {
    expect(collectUserJvmArgs(["-Dscope=global"], ["-Dscope=instance"])).toEqual(["-Dscope=global", "-Dscope=instance"]);
    expect(() => collectUserJvmArgs(["-Xmx4G"], [])).toThrow(/最大内存/);
    expect(() => collectUserJvmArgs(["-javaagent:evil.jar"], [])).toThrow();
  });

  it("never requests a minimum heap above the maximum", async () => {
    const service = Object.create(LaunchService.prototype) as {
      resolveLaunchMemory(instance: Record<string, unknown>): Promise<{ minMb: number | null; maxMb: number }>;
    };
    await expect(service.resolveLaunchMemory({ memoryMinMb: 4096, memoryMaxMb: 2048 })).resolves.toMatchObject({ minMb: 2048, maxMb: 2048 });
    await expect(service.resolveLaunchMemory({ memoryMinMb: null, memoryMaxMb: 2048 })).resolves.toMatchObject({ minMb: null });
  });

  it("supports year-based Minecraft versions", () => {
    const args: string[] = [];
    applyQuickPlayArgs(args, "26.4.1", { server: "mc.example.com" }, () => true);
    expect(args).toEqual(["--quickPlayMultiplayer", "mc.example.com"]);
    expect(requiredMajorForVersion("26.4.1")).toBe(25);
    expect(requiredMajorForVersion("1.21.8")).toBe(21);
  });
});

describe("install failure event", () => {
  it("publishes one FAILED snapshot with the reason after persisting lastError", async () => {
    let persisted!: () => void;
    const setStatus = vi.fn(() => new Promise<void>((resolve) => { persisted = resolve; }));
    const publish = vi.fn();
    const downloads = { events: new EventEmitter(), list: () => [], stats: () => ({ aggregateSpeedBps: 0 }) };
    const manager = new InstallationManager(
      makeConfig(), {} as never, {} as never, {} as never, {} as never, { setStatus } as never,
      {} as never, downloads as never, { publish } as never, makeLogger(),
    );
    const internals = manager as unknown as {
      sessions: Map<string, unknown>;
      fail(id: string, session: unknown, err: unknown): void;
    };
    const session = { instanceId: "one", phase: "DOWNLOADING", pending: new Map(), completedBytes: 0, trackerOff: vi.fn() };
    internals.sessions.set("one", session);
    internals.fail("one", session, new Error("disk full"));

    expect(publish).not.toHaveBeenCalled();
    persisted();
    await vi.waitFor(() => expect(publish).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0]?.[1]).toMatchObject({ phase: "FAILED", error: "disk full" });
    expect(setStatus.mock.calls).toEqual([["one", "BROKEN", { lastError: "disk full" }]]);
  });
});

describe("content contract", () => {
  function makeContent(client: Record<string, unknown>, versions: unknown[], instancesDir = os.tmpdir()) {
    const instances = {
      require: vi.fn(async () => ({ id: "inst-1", minecraftVersion: "1.20.1", loader: "fabric" })),
      gameDirectory: () => instancesDir,
    };
    return new ContentManager(
      makeConfig(), { client } as never, instances as never, new EventBus(), makeLogger(), {} as never,
      { versions: vi.fn(async () => versions) } as never,
    );
  }

  it("finds updates when the installed row stores a database version id", async () => {
    const release = (id: string) => ({
      id, versionName: id, minecraftVersions: ["1.20.1"], loader: null, loaders: ["fabric"], fileUrl: `https://cdn/${id}.jar`,
    });
    const row = (type: string) => ({
      instanceId: "inst-1", versionId: "cuid-of-v1", fileName: "a.jar", type,
      marketItem: { externalId: `proj-${type}`, provider: "modrinth", name: type, type },
    });
    const manager = makeContent({
      installedContent: { findMany: async () => [row("mod"), row("world"), row("datapack")] },
      marketVersion: { findUnique: async () => ({ versionName: "v1", fileUrl: "https://cdn/v1.jar" }) },
    }, [release("v2"), release("v1")]);
    const updates = await manager.checkMarketUpdates("inst-1");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ projectId: "proj-mod", currentVersionName: "v1", latestVersionId: "v2" });
  });

  it("reports the real size of a disabled mod", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "contract-")); dirs.push(dir);
    fs.mkdirSync(path.join(dir, "mods"));
    fs.writeFileSync(path.join(dir, "mods", "a.jar.disabled"), "12345");
    const list = await makeContent({}, [], dir).list("inst-1", "mod");
    expect(list).toEqual([{ fileName: "a.jar", size: 5, mtimeMs: expect.any(Number), enabled: false }]);
    expect(list[0]!.mtimeMs).toBeGreaterThan(0);
  });
});

describe("LogBuffer cursor", () => {
  it("keeps the newest id after clearing and starts at 0", () => {
    const buffer = new LogBuffer();
    expect(buffer.lastId).toBe(0);
    buffer.push("info", "a");
    buffer.push("info", "b");
    buffer.clear();
    expect(buffer.lastId).toBe(2);
  });
});
