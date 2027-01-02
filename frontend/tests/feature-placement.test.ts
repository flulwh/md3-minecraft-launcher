import { describe, expect, it } from "vitest";
import { FEATURES } from "../src/features/catalog";
import { featuresFor, placementCounts, slotFor, type FeatureSlot } from "../src/features/placement";

const SLOTS: FeatureSlot[] = [
  "dock", "top", "home", "instances", "marketplace", "downloads",
  "multiplayer", "settings", "accounts", "diagnostics", "utilities",
];

describe("feature placement", () => {
  it("assigns every N001-N200 feature to exactly one home region", () => {
    expect(FEATURES).toHaveLength(200);
    const seen = new Set<string>();
    for (const feature of FEATURES) {
      expect(seen.has(feature.id)).toBe(false);
      seen.add(feature.id);
      expect(SLOTS).toContain(slotFor(feature));
    }
    const counts = placementCounts();
    const total = SLOTS.reduce((sum, slot) => sum + counts[slot], 0);
    expect(total).toBe(200);
    expect(featuresFor("dock").length).toBeGreaterThan(0);
    expect(featuresFor("top").length).toBeGreaterThan(0);
    expect(featuresFor("home").length).toBeGreaterThan(0);
    expect(FEATURES.some((feature) => feature.area === "Beta")).toBe(false);
    expect(slotFor(FEATURES.find((feature) => feature.id === "N053")!)).toBe("home");
    expect(slotFor(FEATURES.find((feature) => feature.id === "N055")!)).toBe("downloads");
    expect(slotFor(FEATURES.find((feature) => feature.id === "N056")!)).toBe("instances");
    expect(slotFor(FEATURES.find((feature) => feature.id === "N057")!)).toBe("settings");
    expect(slotFor(FEATURES.find((feature) => feature.id === "N156")!)).toBe("top");
  });
});
