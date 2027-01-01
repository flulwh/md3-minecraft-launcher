import { describe, expect, it } from "vitest";
import { createSpring, springs } from "@usefluid/motion";
import { scaleTokens } from "../src/motion/scale";
import { motionTokens } from "../src/motion/config";

describe("scale motion tokens", () => {
  it("keeps hover larger than rest and press smaller than rest", () => {
    expect(scaleTokens.hover).toBeGreaterThan(1);
    expect(scaleTokens.controlHover).toBeGreaterThan(1);
    expect(scaleTokens.press).toBeLessThan(1);
    expect(scaleTokens.controlPress).toBeLessThan(scaleTokens.press);
    expect(scaleTokens.enter).toBeLessThan(1);
    expect(scaleTokens.page).toBeLessThan(1);
    expect(scaleTokens.followPx).toBeGreaterThan(0);
    expect(scaleTokens.followPx).toBeLessThanOrEqual(4);
  });

  it("uses interruptible snappy springs for pointer scale", () => {
    expect(motionTokens.spring.snappy.type).toBe("spring");
    expect(motionTokens.spring.snappy.stiffness).toBeGreaterThan(motionTokens.spring.smooth.stiffness);
    expect(motionTokens.spring.snappy.damping).toBeGreaterThan(0);
  });

  it("settles a Fluid spring on the target without leftover travel", () => {
    const spring = createSpring(0, springs.snappy);
    spring.target = 1;
    for (let i = 0; i < 240; i += 1) spring.step(1 / 60);
    expect(spring.value).toBeCloseTo(1, 3);
    expect(Math.abs(spring.velocity)).toBeLessThan(0.05);
  });
});
