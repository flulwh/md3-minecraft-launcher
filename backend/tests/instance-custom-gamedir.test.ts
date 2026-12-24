import { describe, expect, it, vi } from "vitest";
import { InstanceService, instanceCreateSchema, instancePatchSchema } from "../src/services/instance-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

describe("instance customGameDir", () => {
  it("accepts customGameDir in create and patch schemas", () => {
    const created = instanceCreateSchema.parse({
      name: "x",
      minecraftVersion: "1.20.1",
      loader: "vanilla",
      customGameDir: "D:\\MC\\my-instance",
    });
    expect(created.customGameDir).toBe("D:\\MC\\my-instance");
    expect(instancePatchSchema.parse({ customGameDir: null }).customGameDir).toBeNull();
    expect(() => instancePatchSchema.parse({ customGameDir: "x".repeat(1025) })).toThrow();
  });

  it("resolves effective game dir from a row via gameDirectoryOf", () => {
    const service = new InstanceService(makeConfig(), { client: { instance: { findUnique: vi.fn() } } } as never, { publish: vi.fn() } as never, makeLogger());
    expect(service.gameDirectoryOf({ id: "inst1", customGameDir: "D:\\MC\\my-instance" })).toBe("D:\\MC\\my-instance");
    expect(service.gameDirectoryOf({ id: "inst1", customGameDir: null })).toMatch(/\.minecraft$/);
    expect(service.gameDirectoryOf({ id: "inst1", customGameDir: "   " })).toMatch(/\.minecraft$/);
  });
});
