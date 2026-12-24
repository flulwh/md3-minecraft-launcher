// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { MARKET_CATEGORIES_BY_TYPE, categoriesForType } from "../src/components/MarketFilters";
import { supportsInstance } from "../src/lib/marketCompatibility";
import type { MarketContentType, MarketVersion } from "../src/api/types";

describe("type-aware market categories", () => {
  it("offers a non-empty, duplicate-free category set for every resource type", () => {
    for (const type of Object.keys(MARKET_CATEGORIES_BY_TYPE) as MarketContentType[]) {
      const categories = categoriesForType(type);
      expect(categories.length).toBeGreaterThan(0);
      expect(new Set(categories.map((entry) => entry.value)).size).toBe(categories.length);
    }
  });

  it("does not leak mod-only or shader-only facets across types", () => {
    const mod = categoriesForType("mod").map((entry) => entry.value);
    const modpack = categoriesForType("modpack").map((entry) => entry.value);
    const shader = categoriesForType("shader").map((entry) => entry.value);
    const resourcepack = categoriesForType("resourcepack").map((entry) => entry.value);
    expect(mod).toContain("library");
    expect(modpack).not.toContain("library");
    expect(modpack).toContain("quests");
    expect(shader).toContain("ultra");
    expect(shader).not.toContain("64x");
    expect(resourcepack).toContain("64x");
    expect(resourcepack).not.toContain("ultra");
  });

  it("returns no shared category list for the all-resources overview", () => {
    expect(categoriesForType("all")).toEqual([]);
    expect(categoriesForType(undefined)).toEqual([]);
  });
});

describe("modpack loader compatibility", () => {
  const version = {
    minecraftVersions: ["1.20.1"],
    loaders: ["fabric"],
  } as MarketVersion;

  it("applies the loader facet to modpacks as well as mods", () => {
    expect(supportsInstance(version, "modpack", { minecraftVersion: "1.20.1", loader: "fabric" })).toBe(true);
    expect(supportsInstance(version, "modpack", { minecraftVersion: "1.20.1", loader: "forge" })).toBe(false);
  });

  it("keeps resource packs and shaders loader-agnostic", () => {
    expect(supportsInstance(version, "resourcepack", { minecraftVersion: "1.20.1", loader: "forge" })).toBe(true);
    expect(supportsInstance(version, "shader", { minecraftVersion: "1.20.1", loader: "quilt" })).toBe(true);
  });
});
