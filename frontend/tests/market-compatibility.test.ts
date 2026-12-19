import { describe, expect, it } from "vitest";
import { supportsInstance } from "../src/lib/marketCompatibility";
import type { MarketVersion } from "../src/api/types";

const release = {
  minecraftVersions: ["1.20.1"], loader: "fabric", loaders: ["fabric", "quilt"],
} as MarketVersion;

describe("market instance compatibility", () => {
  it("accepts each supported loader and rejects incompatible versions and loaders", () => {
    expect(supportsInstance(release, "mod", { minecraftVersion: "1.20.1", loader: "quilt" })).toBe(true);
    expect(supportsInstance(release, "mod", { minecraftVersion: "1.20.1", loader: "forge" })).toBe(false);
    expect(supportsInstance(release, "mod", { minecraftVersion: "1.21", loader: "fabric" })).toBe(false);
  });
  it("does not apply mod-loader restrictions to resource packs", () => {
    expect(supportsInstance(release, "resourcepack", { minecraftVersion: "1.20.1", loader: "vanilla" })).toBe(true);
  });
});
