import { describe, expect, it } from "vitest";
import { motionTokens } from "../src/motion/config";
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
  });
});
