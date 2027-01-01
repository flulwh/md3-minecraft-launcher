import { describe, expect, it } from "vitest";
import { motionTokens } from "../src/motion/config";
import { scaleTokens } from "../src/motion/scale";
import { aetherColors } from "../src/design-system/tokens/colors";

describe("Aether foundation", () => {
  it("uses increasing positive motion durations in seconds", () => {
    const d = motionTokens.duration;
    expect(0 < d.instant && d.instant < d.fast && d.fast < d.normal && d.normal < d.slow && d.slow < d.cinematic).toBe(true);
  });
  it("defines stable named colors and damped springs", () => {
    expect(aetherColors.obsidian).toBe("#101318");
    for (const spring of Object.values(motionTokens.spring)) {
      expect(spring.stiffness).toBeGreaterThan(0);
      expect(spring.damping).toBeGreaterThan(0);
    }
    expect(scaleTokens.hover).toBeGreaterThan(1);
    expect(scaleTokens.press).toBeLessThan(1);
  });
});

describe("motion preferences", () => {
  it("never overrides the operating system's reduced-motion setting", async () => {
    const { effectiveMotion } = await import("../src/motion/preferences");
    expect(effectiveMotion("full", true)).toBe("reduced");
    expect(effectiveMotion("balanced", true)).toBe("reduced");
    expect(effectiveMotion("off", true)).toBe("off");
    expect(effectiveMotion("full", false)).toBe("full");
    expect(effectiveMotion("balanced", false)).toBe("balanced");
    expect(effectiveMotion("reduced", false)).toBe("reduced");
  });
});
