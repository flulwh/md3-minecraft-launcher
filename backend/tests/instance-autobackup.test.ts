import { describe, expect, it } from "vitest";
import { instancePatchSchema } from "../src/services/instance-service.js";

describe("instance autoBackup", () => {
  it("accepts autoBackup in the patch schema", () => {
    expect(instancePatchSchema.parse({ autoBackup: true }).autoBackup).toBe(true);
    expect(instancePatchSchema.parse({ autoBackup: false }).autoBackup).toBe(false);
    // absent field stays undefined (does not flip the flag)
    expect(instancePatchSchema.parse({}).autoBackup).toBeUndefined();
  });
});