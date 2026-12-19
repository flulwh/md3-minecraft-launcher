import { describe, expect, it, vi } from "vitest";
import { JavaService } from "../src/services/java-service.js";
import { makeLogger } from "./helpers.js";

describe("JavaService.scan", () => {
  it("forwards the deep option, merges stats, and persists detected runtimes", async () => {
    const detectAllDetailed = vi.fn(async (options: { deep?: boolean }) => ({
      runtimes: [
        {
          path: "C:/jdk-21/bin/java.exe",
          majorVersion: 21,
          architecture: "x86_64",
          source: "system" as const,
        },
      ],
      stats: {
        candidates: 3,
        unique: 1,
        probed: 1,
        cached: 0,
        failed: 2,
        durationMs: 42,
        deep: options.deep === true,
        sources: { env: 1, path: 1, wellKnown: 0, registry: 0, managed: 0, deep: 1 },
        dirsScanned: 120,
      },
    }));
    const findMany = vi.fn(async () => []);
    const upsert = vi.fn(async () => ({}));
    const manager = { detectAllDetailed, probeExplicitPath: vi.fn(), selectForRequirement: vi.fn(), fallbackMajorFor: vi.fn() };
    const db = { client: { javaRuntimeRecord: { findMany, upsert } } };
    const service = new JavaService(manager as never, db as never, makeLogger());

    const result = await service.scan({ deep: true });

    expect(detectAllDetailed).toHaveBeenCalledWith({ deep: true });
    expect(result.runtimes).toHaveLength(1);
    expect(result.stats?.deep).toBe(true);
    expect(result.stats?.dirsScanned).toBe(120);
    expect(result.stats?.unique).toBe(1);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { path: "C:/jdk-21/bin/java.exe" },
      }),
    );
  });

  it("keeps explicit DB runtimes that the scan did not detect", async () => {
    const detectAllDetailed = vi.fn(async () => ({
      runtimes: [],
      stats: {
        candidates: 0,
        unique: 0,
        probed: 0,
        cached: 0,
        failed: 0,
        durationMs: 1,
        deep: false,
        sources: { env: 0, path: 0, wellKnown: 0, registry: 0, managed: 0, deep: 0 },
      },
    }));
    const probeExplicitPath = vi.fn(async () => {
      throw new Error("binary is gone");
    });
    const findMany = vi.fn(async () => [
      {
        path: "C:/manual/java.exe",
        majorVersion: 17,
        architecture: "x86_64",
        vendor: "Eclipse Adoptium",
        versionString: "17.0.9",
        source: "explicit",
      },
    ]);
    const upsert = vi.fn(async () => ({}));
    const manager = { detectAllDetailed, probeExplicitPath, selectForRequirement: vi.fn(), fallbackMajorFor: vi.fn() };
    const db = { client: { javaRuntimeRecord: { findMany, upsert } } };
    const service = new JavaService(manager as never, db as never, makeLogger());

    const result = await service.scan();

    expect(detectAllDetailed).toHaveBeenCalledWith({});
    expect(result.runtimes).toEqual([
      {
        path: "C:/manual/java.exe",
        majorVersion: 17,
        architecture: "x86_64",
        vendor: "Eclipse Adoptium",
        versionString: "17.0.9",
        source: "explicit",
      },
    ]);
    expect(upsert).not.toHaveBeenCalled();
  });
});
