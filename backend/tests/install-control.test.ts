import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { InstallationManager, type InstallControlResult } from "../src/installation/manager.js";
import { instanceRoutes } from "../src/api/routes/instances.js";
import { AppError } from "../src/errors/index.js";
import type { InstallPhase } from "../src/installation/state.js";
import { makeConfig, makeLogger } from "./helpers.js";

interface TestTask { taskId: string; dest: string; status: "pending" | "downloading" | "paused" | "completed" }

function makeHarness() {
  const tasks: TestTask[] = [];
  const downloadManager = {
    events: new EventEmitter(),
    list: () => tasks,
    pause: vi.fn((taskId: string) => { const t = tasks.find((x) => x.taskId === taskId); if (t && (t.status === "pending" || t.status === "downloading")) { t.status = "paused"; return true; } return false; }),
    resume: vi.fn((taskId: string) => { const t = tasks.find((x) => x.taskId === taskId); if (t && t.status === "paused") { t.status = "pending"; return true; } return false; }),
    cancel: vi.fn((taskId: string) => { const t = tasks.find((x) => x.taskId === taskId); if (t && t.status !== "completed") { t.status = "completed"; return true; } return false; }),
    stats: () => ({ aggregateSpeedBps: 0 }),
  };
  const setStatus = vi.fn(async () => {});
  const instances = {
    // Never resolves: keeps a resumed run() parked at its first await so tests can
    // observe the synchronous state without driving a real install pipeline.
    get: vi.fn(() => new Promise(() => {})),
    setStatus,
  };
  const publish = vi.fn();
  const bus = { publish };
  const manager = new InstallationManager(
    makeConfig(),
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    instances as never,
    {} as never,
    downloadManager as never,
    bus as never,
    makeLogger(),
  );
  const sessions = (manager as unknown as { sessions: Map<string, Record<string, unknown>> }).sessions;
  function addSession(instanceId: string, phase: InstallPhase, control: "run" | "pause" | "cancel" = "run"): Record<string, unknown> {
    const session: Record<string, unknown> = {
      instanceId,
      phase,
      control,
      pending: new Map<string, number>(),
      completedBytes: 0,
      firstRun: false,
      loaderBuilt: true,
      trackerOff: vi.fn(),
    };
    sessions.set(instanceId, session);
    return session;
  }
  return { manager, sessions, addSession, tasks, downloadManager, instances, setStatus, publish };
}

describe("InstallationManager pause/resume/cancel results", () => {
  it("reports NO_SESSION when there is no live session for any action", () => {
    const { manager } = makeHarness();
    for (const action of ["pause", "resume", "cancel"] as const) {
      const result = manager[action]("missing");
      expect(result).toMatchObject({ applied: false, reason: "NO_SESSION" });
      expect(result.phase).toBeUndefined();
    }
  });

  it("pauses an active DOWNLOADING session, suspends its pending tasks, and is idempotent", () => {
    const h = makeHarness();
    const s = h.addSession("one", "DOWNLOADING");
    const pending = s.pending as Map<string, number>;
    pending.set("C:/dl/a.jar", 10);
    pending.set("C:/dl/b.jar", 10);
    pending.set("C:/dl/c.jar", 10);
    h.tasks.push(
      { taskId: "t1", dest: "C:/dl/a.jar", status: "downloading" },
      { taskId: "t2", dest: "C:/dl/b.jar", status: "pending" },
      { taskId: "t3", dest: "C:/dl/c.jar", status: "paused" },
      { taskId: "t4", dest: "C:/dl/other.jar", status: "downloading" },
    );

    const first = h.manager.pause("one");
    expect(first).toEqual({ applied: true, phase: "DOWNLOADING" });
    expect(s.control).toBe("pause");
    expect(h.downloadManager.pause).toHaveBeenCalledTimes(2);
    expect(h.downloadManager.pause).toHaveBeenCalledWith("t1");
    expect(h.downloadManager.pause).toHaveBeenCalledWith("t2");
    expect(h.downloadManager.pause).not.toHaveBeenCalledWith("t4");

    // Repeating the pause while the control flag is already set is an idempotent success.
    const second = h.manager.pause("one");
    expect(second).toEqual({ applied: true, idempotent: true, phase: "DOWNLOADING" });
  });

  it("treats pausing an already PAUSED session as an idempotent success", () => {
    const h = makeHarness();
    h.addSession("one", "PAUSED");
    expect(h.manager.pause("one")).toEqual({ applied: true, idempotent: true, phase: "PAUSED" });
  });

  it("rejects pause for terminal phases, FINALIZING, and a cancelling session", () => {
    const h = makeHarness();
    for (const phase of ["READY", "FAILED"] as const) {
      h.addSession(phase, phase);
      expect(h.manager.pause(phase)).toMatchObject({ applied: false, reason: "INVALID_STATE", phase });
    }
    h.addSession("fin", "FINALIZING");
    expect(h.manager.pause("fin")).toMatchObject({ applied: false, reason: "INVALID_STATE", phase: "FINALIZING" });
    const cancelling = h.addSession("cancel", "DOWNLOADING", "cancel");
    expect(h.manager.pause("cancel")).toMatchObject({ applied: false, reason: "CANCELLING", phase: "DOWNLOADING" });
    expect(cancelling.control).toBe("cancel");
    h.addSession("phase-cancelling", "CANCELLING");
    expect(h.manager.pause("phase-cancelling")).toMatchObject({ applied: false, reason: "CANCELLING", phase: "CANCELLING" });
  });

  it("refuses to resume a session that is not PAUSED and leaves it untouched", () => {
    const h = makeHarness();
    const s = h.addSession("one", "DOWNLOADING");
    expect(h.manager.resume("one")).toMatchObject({ applied: false, reason: "NOT_PAUSED", phase: "DOWNLOADING" });
    expect(s.control).toBe("run");
    expect(h.instances.get).not.toHaveBeenCalled();
  });

  it("refuses to resume a cancelling or terminal session", () => {
    const h = makeHarness();
    h.addSession("cancel", "DOWNLOADING", "cancel");
    expect(h.manager.resume("cancel")).toMatchObject({ applied: false, reason: "CANCELLING" });
    h.addSession("cancelling", "CANCELLING");
    expect(h.manager.resume("cancelling")).toMatchObject({ applied: false, reason: "CANCELLING" });
    h.addSession("failed", "FAILED");
    expect(h.manager.resume("failed")).toMatchObject({ applied: false, reason: "NOT_PAUSED", phase: "FAILED" });
    expect(h.instances.get).not.toHaveBeenCalled();
  });

  it("resumes a PAUSED session, re-enqueues paused tasks, and only starts one run loop", async () => {
    const h = makeHarness();
    const s = h.addSession("one", "PAUSED");
    const pending = s.pending as Map<string, number>;
    pending.set("C:/dl/a.jar", 10);
    pending.set("C:/dl/b.jar", 10);
    h.tasks.push(
      { taskId: "t1", dest: "C:/dl/a.jar", status: "paused" },
      { taskId: "t2", dest: "C:/dl/b.jar", status: "paused" },
      { taskId: "t3", dest: "C:/dl/other.jar", status: "paused" },
    );

    const first = h.manager.resume("one");
    expect(first).toEqual({ applied: true, phase: "PAUSED" });
    expect(s.control).toBe("run");
    expect(s.resuming).toBe(true);
    expect(h.downloadManager.resume).toHaveBeenCalledTimes(2);
    expect(h.downloadManager.resume).not.toHaveBeenCalledWith("t3");
    // run() is kicked off asynchronously; after one microtask it has reached its first await.
    await Promise.resolve();
    expect(h.instances.get).toHaveBeenCalledTimes(1);

    // A second resume before the session leaves PAUSED must not start another run loop.
    const second = h.manager.resume("one");
    expect(second).toEqual({ applied: true, idempotent: true, phase: "PAUSED" });
    await Promise.resolve();
    expect(h.instances.get).toHaveBeenCalledTimes(1);
  });

  it("cancels an active session, cancels its tasks, and is idempotent", () => {
    const h = makeHarness();
    const s = h.addSession("one", "DOWNLOADING");
    const pending = s.pending as Map<string, number>;
    pending.set("C:/dl/a.jar", 10);
    pending.set("C:/dl/b.jar", 10);
    h.tasks.push(
      { taskId: "t1", dest: "C:/dl/a.jar", status: "downloading" },
      { taskId: "t2", dest: "C:/dl/b.jar", status: "completed" },
      { taskId: "t3", dest: "C:/dl/other.jar", status: "downloading" },
    );

    const first = h.manager.cancel("one");
    expect(first).toEqual({ applied: true, phase: "DOWNLOADING" });
    expect(s.control).toBe("cancel");
    expect(s.stage).toBe("正在取消…");
    expect(h.downloadManager.cancel).toHaveBeenCalledTimes(1);
    expect(h.downloadManager.cancel).toHaveBeenCalledWith("t1");
    expect(h.publish).toHaveBeenCalledTimes(1);

    const second = h.manager.cancel("one");
    expect(second).toEqual({ applied: true, idempotent: true, phase: "DOWNLOADING" });
    expect(h.publish).toHaveBeenCalledTimes(1);
  });

  it("cancelling a PAUSED session moves it straight to CANCELLED and removes the session", async () => {
    const h = makeHarness();
    const s = h.addSession("one", "PAUSED");
    const result = h.manager.cancel("one");
    expect(result).toEqual({ applied: true, phase: "CANCELLED" });
    expect(s.phase).toBe("CANCELLED");
    expect(h.setStatus).toHaveBeenCalledWith("one", "CREATED");
    await vi.waitFor(() => expect(h.sessions.has("one")).toBe(false));
    expect(h.publish).toHaveBeenCalledWith("install.progress", expect.objectContaining({ phase: "CANCELLED" }), "one");
    // Once the terminal publish removed the session, a repeated cancel reports NO_SESSION.
    expect(h.manager.cancel("one")).toMatchObject({ applied: false, reason: "NO_SESSION" });
  });

  it("rejects cancel for READY/FAILED sessions but treats an in-memory CANCELLED session as idempotent", () => {
    const h = makeHarness();
    for (const phase of ["READY", "FAILED"] as const) {
      h.addSession(phase, phase);
      expect(h.manager.cancel(phase)).toMatchObject({ applied: false, reason: "INVALID_STATE", phase });
    }
    h.addSession("done", "CANCELLED");
    expect(h.manager.cancel("done")).toEqual({ applied: true, idempotent: true, phase: "CANCELLED" });
  });
});

describe("install control routes", () => {
  async function buildApp(manager: InstallationManager) {
    const app = Fastify();
    const logger = makeLogger();
    const container = {
      installs: manager,
      instances: {} as never,
      logger,
      config: makeConfig(),
    };
    app.setErrorHandler((error: Error & { statusCode?: number }, _req: FastifyRequest, reply: FastifyReply) => {
      if (error instanceof AppError) {
        return reply.code(error.httpStatus).send({ success: false, error: error.toJSON() });
      }
      return reply.code(error.statusCode ?? 500).send({ success: false, error: { code: "INTERNAL_ERROR", message: error.message } });
    });
    await app.register(instanceRoutes, container as never);
    return app;
  }
  function call(app: FastifyInstance, action: "pause" | "resume" | "cancel", id: string) {
    return app.inject({ method: "POST", url: `/api/v1/instances/${id}/install/${action}` });
  }

  it("returns 404 NOT_FOUND with details when no live session exists", async () => {
    const h = makeHarness();
    const app = await buildApp(h.manager);
    try {
      for (const action of ["pause", "resume", "cancel"] as const) {
        const res = await call(app, action, "missing");
        expect(res.statusCode).toBe(404);
        expect(res.json()).toMatchObject({
          success: false,
          error: { code: "NOT_FOUND", details: { action, instanceId: "missing", reason: "NO_SESSION" } },
        });
      }
    } finally {
      await app.close();
    }
  });

  it("returns 409 CONFLICT when the session phase does not allow the action", async () => {
    const h = makeHarness();
    h.addSession("downloading", "DOWNLOADING");
    h.addSession("failed", "FAILED");
    const app = await buildApp(h.manager);
    try {
      const resume = await call(app, "resume", "downloading");
      expect(resume.statusCode).toBe(409);
      expect(resume.json()).toMatchObject({
        success: false,
        error: { code: "CONFLICT", details: { action: "resume", instanceId: "downloading", reason: "NOT_PAUSED", phase: "DOWNLOADING" } },
      });
      const cancel = await call(app, "cancel", "failed");
      expect(cancel.statusCode).toBe(409);
      expect(cancel.json()).toMatchObject({
        success: false,
        error: { code: "CONFLICT", details: { action: "cancel", instanceId: "failed", reason: "INVALID_STATE", phase: "FAILED" } },
      });
    } finally {
      await app.close();
    }
  });

  it("returns the real success payload for applied and idempotent requests", async () => {
    const h = makeHarness();
    h.addSession("downloading", "DOWNLOADING");
    h.addSession("paused", "PAUSED");
    const app = await buildApp(h.manager);
    try {
      const pause = await call(app, "pause", "downloading");
      expect(pause.statusCode).toBe(200);
      expect(pause.json()).toEqual({ success: true, data: { applied: true, paused: true, phase: "DOWNLOADING" } });

      const repeat = await call(app, "pause", "downloading");
      expect(repeat.statusCode).toBe(200);
      expect(repeat.json()).toEqual({
        success: true,
        data: { applied: true, paused: true, idempotent: true, phase: "DOWNLOADING" },
      });

      const resume = await call(app, "resume", "paused");
      expect(resume.statusCode).toBe(200);
      expect(resume.json()).toEqual({ success: true, data: { applied: true, resumed: true, phase: "PAUSED" } });

      const cancel = await call(app, "cancel", "downloading");
      expect(cancel.statusCode).toBe(200);
      expect(cancel.json()).toEqual({ success: true, data: { applied: true, cancelled: true, phase: "DOWNLOADING" } });
    } finally {
      await app.close();
    }
  });
});
