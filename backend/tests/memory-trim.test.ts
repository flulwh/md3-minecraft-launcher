import { describe, expect, it } from "vitest";
import { MemoryCache } from "../src/infrastructure/cache/cache.js";
import { LogBuffer } from "../src/core/log/log-buffer.js";
import { isProtectedProcess, readMachineMemory, trimMachineMemory } from "../src/core/memory/system-wide-trim.js";

describe("idle memory helpers", () => {
  it("drops expired cache entries without touching live ones", () => {
    const cache = new MemoryCache();
    cache.set("live", "keep", 60_000);
    cache.set("stale", "drop", 1);
    const removed = cache.pruneExpired(Date.now() + 5);
    expect(removed).toBe(1);
    expect(cache.get("live")).toBe("keep");
    expect(cache.get("stale")).toBeUndefined();
    expect(cache.size).toBe(1);
  });

  it("keeps only the newest log records when trimming an idle buffer", () => {
    const logs = new LogBuffer(20);
    for (let i = 0; i < 12; i++) logs.push("info", `line-${i}`);
    expect(logs.trimTo(4)).toBe(8);
    expect(logs.size).toBe(4);
    expect(logs.list({ limit: 10 }).map((entry) => entry.text)).toEqual(["line-8", "line-9", "line-10", "line-11"]);
  });

  it("keeps critical system processes out of the machine trim set", () => {
    expect(isProtectedProcess("csrss.exe", 880)).toBe(true);
    expect(isProtectedProcess("lsass", 912)).toBe(true);
    expect(isProtectedProcess("svchost", 1200)).toBe(true);
    expect(isProtectedProcess("System", 4)).toBe(true);
    expect(isProtectedProcess("chrome", 4321)).toBe(false);
    expect(isProtectedProcess("explorer.exe", 2400)).toBe(true);
    expect(isProtectedProcess("flu", 5100)).toBe(false);
  });

  it("reads a whole-machine memory snapshot with used percentage", () => {
    const snap = readMachineMemory();
    expect(snap.totalMb).toBeGreaterThan(0);
    expect(snap.availableMb).toBeGreaterThanOrEqual(0);
    expect(snap.usedMb).toBe(snap.totalMb - snap.availableMb);
    expect(snap.usedPct).toBeGreaterThanOrEqual(0);
    expect(snap.usedPct).toBeLessThanOrEqual(100);
  });

  it("trims reclaimable machine memory without terminating processes", async () => {
    const report = await trimMachineMemory();
    expect(report.before.totalMb).toBe(report.after.totalMb);
    expect(report.examined).toBeGreaterThan(0);
    expect(report.skippedProtected).toBeGreaterThan(0);
    expect(report.trimmed + report.skippedDenied + report.skippedProtected).toBe(report.examined);
    expect(report.after.availableMb).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
