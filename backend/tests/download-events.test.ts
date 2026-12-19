import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wireDownloadEvents } from "../src/services/download-service.js";
import type { DownloadManager } from "../src/core/download/download-manager.js";
import type { DownloadTaskSnapshot } from "../src/core/download/types.js";
import { EventBus, Events, type EventEnvelope } from "../src/websocket/events.js";

afterEach(() => vi.useRealTimers());
const snapshot = (taskId: string, status: DownloadTaskSnapshot["status"] = "downloading"): DownloadTaskSnapshot => ({
  taskId, status, kind: "asset", dest: "/game/asset", receivedBytes: 5, totalBytes: 10,
  progressPct: 50, speedBps: 10, etaSec: 1, retryCount: 0,
});
function fixture() {
  const events = new EventEmitter();
  const bus = new EventBus();
  const received: EventEnvelope[] = [];
  bus.subscribe((event) => received.push(event));
  wireDownloadEvents({ events } as DownloadManager, bus);
  return { events, received };
}

describe("download event bridge", () => {
  it("publishes the real taskId and only the latest progress per task", async () => {
    vi.useFakeTimers();
    const { events, received } = fixture();
    events.emit("progress", snapshot("a"));
    events.emit("progress", { ...snapshot("a"), receivedBytes: 8 });
    events.emit("progress", snapshot("b"));
    await vi.advanceTimersByTimeAsync(250);
    expect(received).toHaveLength(1);
    expect(received[0]?.type).toBe(Events.DOWNLOAD_PROGRESS);
    expect(received[0]?.data).toEqual({ tasks: [
      expect.objectContaining({ taskId: "a", receivedBytes: 8 }),
      expect.objectContaining({ taskId: "b" }),
    ] });
  });
  it.each(["task-paused", "task-cancelled", "task-failed", "task-completed"])("does not emit buffered progress after %s", async (event) => {
    vi.useFakeTimers();
    const { events, received } = fixture();
    events.emit("progress", snapshot("a"));
    events.emit(event, snapshot("a", event === "task-paused" ? "paused" : event === "task-cancelled" ? "cancelled" : event === "task-failed" ? "failed" : "completed"));
    await vi.advanceTimersByTimeAsync(350);
    expect(received.some((item) => item.type === Events.DOWNLOAD_PROGRESS)).toBe(false);
    expect(JSON.stringify(received)).toContain('"taskId":"a"');
  });
});
