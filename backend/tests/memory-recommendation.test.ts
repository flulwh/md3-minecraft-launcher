import { describe, expect, it } from "vitest";
import { heapCapMb, minecraftMinor, recommendMemory } from "../src/core/memory/memory-recommendation.js";
import { sliderMaxMb } from "../src/core/memory/system-memory.js";

describe("memory-recommendation", () => {
  it("parses minecraft minor versions", () => {
    expect(minecraftMinor("1.20.1")).toBe(20);
    expect(minecraftMinor("1.7.10")).toBe(7);
    expect(minecraftMinor("1.21")).toBe(21);
    expect(minecraftMinor("unknown")).toBe(0);
  });

  it("caps heap below total physical memory and scales by RAM", () => {
    expect(heapCapMb(4096)).toBe(2048);
    expect(heapCapMb(8192)).toBe(4915);
    expect(heapCapMb(16384)).toBe(10649);
    expect(heapCapMb(65536)).toBe(12288);
  });

  it("recommends a sane heap for vanilla, loaders and mod counts", () => {
    const vanilla = recommendMemory({ totalMemMb: 16384, minecraftVersion: "1.20.1", loader: "vanilla" });
    expect(vanilla.recommendedMb).toBe(2048);
    expect(vanilla.recommendedMb).toBeLessThanOrEqual(vanilla.maxMb);

    const forge = recommendMemory({ totalMemMb: 16384, minecraftVersion: "1.20.1", loader: "forge" });
    expect(forge.recommendedMb).toBe(3072);

    const modded = recommendMemory({ totalMemMb: 16384, minecraftVersion: "1.20.1", loader: "fabric", modCount: 100 });
    expect(modded.recommendedMb).toBe(4096);
    expect(modded.reason).toContain("100 个模组");
  });

  it("never exceeds the physical memory cap on small machines", () => {
    const small = recommendMemory({ totalMemMb: 4096, minecraftVersion: "1.21", loader: "forge", modCount: 300 });
    expect(small.recommendedMb).toBeLessThanOrEqual(2048);
    expect(small.minMb).toBeLessThanOrEqual(small.recommendedMb);
  });

  it("lowers the recommendation when free RAM is tight", () => {
    const tight = recommendMemory({
      totalMemMb: 16384,
      freeMemMb: 3072,
      minecraftVersion: "1.20.1",
      loader: "fabric",
      modCount: 120,
    });
    expect(tight.recommendedMb).toBeLessThanOrEqual(2048);
    expect(tight.reason).toContain("可用内存");
  });

  it("lets the manual slider go past 8 GB on a large machine", () => {
    expect(sliderMaxMb(8192)).toBeGreaterThanOrEqual(6144);
    expect(sliderMaxMb(32768)).toBeGreaterThanOrEqual(10240);
    expect(sliderMaxMb(32768)).toBeLessThanOrEqual(24576);
  });
});
