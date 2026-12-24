import { describe, expect, it } from "vitest";
import { LaunchService } from "../src/services/launch-service.js";

function minutesAgo(min: number): Date { return new Date(Date.now() - min * 60_000); }

describe("launch playtime stats", () => {
  it("aggregates per-instance seconds from ended and live sessions", async () => {
    const svc = Object.create(LaunchService.prototype) as LaunchService;
    (svc as unknown as { db: { client: unknown } }).db = {
      client: {
        launchSession: {
          findMany: async () => [
            { instanceId: "a", startedAt: minutesAgo(60), endedAt: minutesAgo(40), status: "stopped" },
            { instanceId: "a", startedAt: minutesAgo(30), endedAt: minutesAgo(20), status: "stopped" },
            { instanceId: "b", startedAt: minutesAgo(10), endedAt: null, status: "running" },
            { instanceId: "c", startedAt: minutesAgo(5), endedAt: minutesAgo(5), status: "crashed" },
          ],
        },
      },
    };
    const stats = await svc.playtimeStats();
    expect(stats.totalSeconds).toBeGreaterThan(0);
    const a = stats.instances.find((i) => i.instanceId === "a");
    expect(a?.totalSeconds).toBe(30 * 60);
    expect(a?.sessions).toBe(2);
    const b = stats.instances.find((i) => i.instanceId === "b");
    expect(b!.totalSeconds).toBeGreaterThanOrEqual(9 * 60);
    const c = stats.instances.find((i) => i.instanceId === "c");
    expect(c?.totalSeconds).toBe(0);
    // sorted desc by playtime
    expect(stats.instances[0]!.instanceId).toBe(a!.instanceId);
  });
});
