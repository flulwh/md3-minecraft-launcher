import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { attachDownloadPersistence, resumeInterruptedDownloads } from "../src/core/download/download-persistence.js";
import type { DownloadTaskSnapshot } from "../src/core/download/types.js";
import type { DownloadManager } from "../src/core/download/download-manager.js";
import type { Database } from "../src/infrastructure/database/database.js";
import { makeLogger } from "./helpers.js";

function snap(status: DownloadTaskSnapshot["status"]): DownloadTaskSnapshot {
  return { taskId: "one", status, kind: "asset", dest: "/tmp/file", url: "https://one.test/file", urls: ["https://one.test/file", "https://mirror.test/file"], receivedBytes: 12, totalBytes: null, progressPct: 0, speedBps: 0, etaSec: null, retryCount: 0 };
}

describe("download lifecycle persistence", () => {
  it("serializes state writes and retains source metadata when paused", async () => {
    const events = new EventEmitter();
    let release!: () => void;
    const writes: Array<{ create: { status: string; bytesTotal: number | null }; update: { status: string; urlsJson: string | null } }> = [];
    const upsert = vi.fn(async (args) => {
      writes.push(args);
      if (writes.length === 1) await new Promise<void>((resolve) => { release = resolve; });
    });
    const db = { client: { downloadTaskRecord: { upsert } } } as unknown as Database;
    const persistence = attachDownloadPersistence({ events } as DownloadManager, db, makeLogger());
    events.emit("task-added", snap("pending"));
    events.emit("task-paused", snap("paused"));
    await Promise.resolve();
    expect(upsert).toHaveBeenCalledTimes(1);
    release();
    await persistence.flush();
    expect(writes.map((w) => w.update.status)).toEqual(["pending", "paused"]);
    expect(writes[1]?.update.urlsJson).toBe(JSON.stringify(snap("paused").urls));
    expect(writes[1]?.create.bytesTotal).toBeNull();
  });

  it("continues to record a later status after a failed write", async () => {
    const events = new EventEmitter();
    const upsert = vi.fn().mockRejectedValueOnce(new Error("db unavailable")).mockResolvedValue({});
    const db = { client: { downloadTaskRecord: { upsert } } } as unknown as Database;
    const persistence = attachDownloadPersistence({ events } as DownloadManager, db, makeLogger());
    events.emit("task-added", snap("pending"));
    events.emit("task-cancelled", snap("cancelled"));
    await persistence.flush();
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[1]?.[0].update.status).toBe("cancelled");
  });

  it("restores stable IDs and paused state without deleting records before enqueue", async () => {
    const rows = [
      { id: "one", status: "paused", kind: "asset", targetPath: "/tmp/one", urlsJson: '["https://one.test/a"]', url: "", bytesTotal: null, hashAlgorithm: null, hashValue: null, provider: null, priority: 0 },
      { id: "two", status: "pending", kind: "asset", targetPath: "/tmp/two", urlsJson: null, url: "https://one.test/b", bytesTotal: 64, hashAlgorithm: null, hashValue: null, provider: null, priority: 0 },
      { id: "bad", status: "pending", kind: "asset", targetPath: "/tmp/bad", urlsJson: null, url: "", bytesTotal: null, hashAlgorithm: null, hashValue: null, provider: null, priority: 0 },
    ];
    const remove = vi.fn();
    const db = { client: { downloadTaskRecord: { findMany: vi.fn().mockResolvedValue(rows), delete: remove } } } as unknown as Database;
    const enqueue = vi.fn((_request, restore) => ({ taskId: restore.taskId, outcome: Promise.resolve() }));
    const count = await resumeInterruptedDownloads({ enqueue } as unknown as DownloadManager, db, makeLogger());
    expect(count).toBe(2);
    expect(enqueue.mock.calls[0]?.[1]).toEqual({ taskId: "one", paused: true });
    expect(enqueue.mock.calls[1]?.[1]).toEqual({ taskId: "two", paused: false });
    expect(remove).not.toHaveBeenCalled();
  });

  it("retains the original record if enqueue fails", async () => {
    const row = { id: "one", status: "pending", kind: "asset", targetPath: "/bad/file", urlsJson: null, url: "https://one.test/file", bytesTotal: null, hashAlgorithm: null, hashValue: null, provider: null, priority: 0 };
    const remove = vi.fn();
    const db = { client: { downloadTaskRecord: { findMany: vi.fn().mockResolvedValue([row]), delete: remove } } } as unknown as Database;
    const enqueue = vi.fn(() => { throw new Error("invalid destination"); });
    expect(await resumeInterruptedDownloads({ enqueue } as unknown as DownloadManager, db, makeLogger())).toBe(0);
    expect(remove).not.toHaveBeenCalled();
  });
});
