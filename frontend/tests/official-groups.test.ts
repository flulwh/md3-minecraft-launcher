import { describe, expect, it } from "vitest";
import { FEATURES } from "../src/features/catalog";
import { groupedFeatureIds } from "../src/features/officialGroups";

describe("official feature groups", () => {
  it("places every new feature in exactly one official section", () => {
    const ids = groupedFeatureIds();
    expect(FEATURES).toHaveLength(200);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(FEATURES.map((feature) => feature.id).sort());
  });
});
