import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { DownloadManager } from "../src/core/download/download-manager.js";
import { attachDownloadPersistence, resumeInterruptedDownloads } from "../src/core/download/download-persistence.js";
import type { Database } from "../src/infrastructure/database/database.js";
import { HttpClient } from "../src/infrastructure/http/http-client.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
const servers: http.Server[] = [];
const managers: DownloadManager[] = [];
afterEach(async () => {
  for (const manager of managers.splice(0)) manager.shutdown();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function fixture() {
  const data = randomBytes(1024 * 1024);
  const ranges: number[] = [];
  const server = http.createServer((req, res) => {
    const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? "")?.[1] ?? 0);
    ranges.push(start);
    res.writeHead(start ? 206 : 200, {
      "Accept-Ranges": "bytes", "Content-Length": data.length - start,
      ...(start ? { "Content-Range": `bytes ${start}-${data.length - 1}/${data.length}` } : {}),
    });
    let pos = start;
    const timer = setInterval(() => {
      if (pos >= data.length) { clearInterval(timer); res.end(); return; }
      const end = Math.min(pos + 16 * 1024, data.length);
      res.write(data.subarray(pos, end)); pos = end;
    }, 15);
    res.on("close", () => clearInterval(timer));
  });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server has no TCP address");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-download-"));
  dirs.push(dir);
  const config = makeConfig({ dataDir: dir, downloadsDir: dir });
  config.env = { ...config.env, DOWNLOAD_CONCURRENCY: 1, HTTP_TIMEOUT_MS: 5000 };
  const manager = new DownloadManager(config, new HttpClient(config), makeLogger());
  managers.push(manager);
  const request = (name: string) => ({ urls: [`http://127.0.0.1:${address.port}/file`], dest: path.join(dir, name), kind: "other" as const, size: data.length });
  return { data, ranges, manager, request };
}

async function waitForProgress(manager: DownloadManager, taskId: string) {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { manager.events.off("progress", onProgress); reject(new Error("no download progress")); }, 5000);
    const onProgress = (snapshot: { taskId: string; receivedBytes: number }) => {
      // The first progress event can precede the disk write of the same chunk.
      if (snapshot.taskId === taskId && snapshot.receivedBytes >= 128 * 1024) {
        clearTimeout(timer); manager.events.off("progress", onProgress); resolve();
      }
    };
    manager.events.on("progress", onProgress);
  });
}

async function bounded<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), 5000); })]); }
  finally { if (timer) clearTimeout(timer); }
}

describe("download scheduling with real local HTTP", () => {
  it("pauses an active stream, deduplicates and resumes the partial file with Range", async () => {
    const { manager, data, ranges, request } = await fixture();
    const req = request("active.bin");
    const { taskId, outcome } = manager.enqueue(req);
    await waitForProgress(manager, taskId);
    expect(manager.pause(taskId)).toBe(true);
    expect((await bounded(outcome)).status).toBe("paused");
    expect(manager.get(taskId)?.status).toBe("paused");
    const size = fs.statSync(`${req.dest}.part`).size;
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThan(data.length);
    expect(manager.enqueue(req).taskId).toBe(taskId);
    const completed = once(manager.events, "task-completed");
    expect(manager.resume(taskId)).toBe(true);
    const same = manager.enqueue(req);
    expect(same.taskId).toBe(taskId);
    expect((await bounded(same.outcome)).status).toBe("completed");
    await bounded(completed);
    expect(manager.get(taskId)?.status).toBe("completed");
    expect(fs.readFileSync(req.dest)).toEqual(data);
    expect(ranges).toContain(size);
  }, 12000);

  it("restores a paused record with its ID and resumes its existing partial file", async () => {
    const { manager, data, ranges, request } = await fixture();
    const req = request("restored.bin");
    const offset = 128 * 1024;
    fs.writeFileSync(`${req.dest}.part`, data.subarray(0, offset));
    const record = { id: "restored-id", status: "paused", kind: req.kind, targetPath: req.dest, urlsJson: "[]", url: req.urls[0], bytesTotal: req.size, hashAlgorithm: null, hashValue: null, provider: null, priority: 0 };
    const states: string[] = [];
    const db = { client: { downloadTaskRecord: {
      findMany: async () => [record],
      upsert: async (args: { update: { status: string } }) => { states.push(args.update.status); },
    } } } as unknown as Database;
    const persistence = attachDownloadPersistence(manager, db, makeLogger());
    expect(await resumeInterruptedDownloads(manager, db, makeLogger())).toBe(1);
    expect(manager.get(record.id)?.status).toBe("paused");
    expect(ranges).toEqual([]);
    const completed = once(manager.events, "task-completed");
    expect(manager.resume(record.id)).toBe(true);
    await bounded(completed);
    await persistence.flush();
    expect(states).toEqual(["paused", "pending", "completed"]);
    expect(ranges).toContain(offset);
    expect(fs.readFileSync(req.dest)).toEqual(data);
  }, 12000);

  it("cancels held queued tasks with a terminal status and settles their outcome", async () => {
    const { manager, request } = await fixture();
    const first = manager.enqueue(request("first.bin"));
    const second = manager.enqueue(request("second.bin"));
    expect(manager.pause(second.taskId)).toBe(true);
    expect(manager.get(second.taskId)?.status).toBe("paused");
    expect(manager.cancel(second.taskId)).toBe(true);
    expect((await bounded(second.outcome)).status).toBe("cancelled");
    expect(manager.get(second.taskId)?.status).toBe("cancelled");
    expect((await bounded(first.outcome)).status).toBe("completed");
  }, 12000);

  it("removes the partial file and reports cancellation after an active task is paused", async () => {
    const { manager, request } = await fixture();
    const req = request("cancel-paused.bin");
    const { taskId, outcome } = manager.enqueue(req);
    await waitForProgress(manager, taskId);
    expect(manager.pause(taskId)).toBe(true);
    expect((await bounded(outcome)).status).toBe("paused");
    expect(fs.existsSync(`${req.dest}.part`)).toBe(true);
    const cancelled = once(manager.events, "task-cancelled");
    expect(manager.cancel(taskId)).toBe(true);
    const [snapshot] = await bounded(cancelled);
    expect(snapshot.status).toBe("cancelled");
    expect(manager.get(taskId)?.status).toBe("cancelled");
    expect(fs.existsSync(`${req.dest}.part`)).toBe(false);
  }, 12000);

  it("resumes a held queued task without scheduling it twice", async () => {
    const { manager, data, request } = await fixture();
    const first = manager.enqueue(request("first-resume.bin"));
    const req = request("queued-resume.bin");
    const queued = manager.enqueue(req);
    expect(manager.pause(queued.taskId)).toBe(true);
    expect(manager.resume(queued.taskId)).toBe(true);
    expect((await bounded(first.outcome)).status).toBe("completed");
    expect((await bounded(queued.outcome)).status).toBe("completed");
    expect(fs.readFileSync(req.dest)).toEqual(data);
    expect(manager.stats().completedTotal).toBe(2);
  }, 12000);

  it("allows resuming synchronously from the paused event without losing the scheduler slot", async () => {
    const { manager, data, request } = await fixture();
    const req = request("again.bin");
    const { taskId, outcome } = manager.enqueue(req);
    await waitForProgress(manager, taskId);
    const completed = once(manager.events, "task-completed");
    manager.events.once("task-paused", () => expect(manager.resume(taskId)).toBe(true));
    expect(manager.pause(taskId)).toBe(true);
    expect((await bounded(outcome)).status).toBe("paused");
    await bounded(completed);
    expect(fs.readFileSync(req.dest)).toEqual(data);
  }, 12000);
});
