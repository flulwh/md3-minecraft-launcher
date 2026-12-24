import { describe, expect, it, vi } from "vitest";
import { instancePatchSchema } from "../src/services/instance-service.js";

describe("instance notes", () => {
  it("accepts notes in the patch schema up to 10000 chars and null to clear", () => {
    expect(instancePatchSchema.parse({ notes: "服务器地址 foo.bar" }).notes).toBe("服务器地址 foo.bar");
    expect(instancePatchSchema.parse({ notes: null }).notes).toBeNull();
    expect(() => instancePatchSchema.parse({ notes: "x".repeat(10001) })).toThrow();
  });
});
