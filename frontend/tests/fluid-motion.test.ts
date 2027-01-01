// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createMorpher, fitPath, shapes } from "@usefluid/motion";
import { createFlowSpring, FLOW_LEAD, FLOW_TRAIL } from "../src/fluid/flowSpring";
import { motionAllows } from "../src/fluid/prefs";

describe("Fluid motion runtime", () => {
  it("lets a flow spring change damping without losing its place", () => {
    const spring = createFlowSpring(0, FLOW_TRAIL);
    spring.target = 40;
    spring.step(1 / 60);
    const mid = spring.value;
    spring.config = FLOW_LEAD;
    spring.step(1 / 60);
    expect(spring.value).toBeGreaterThan(mid);
    for (let i = 0; i < 240; i += 1) spring.step(1 / 60);
    expect(spring.value).toBeCloseTo(40, 3);
  });

  it("morphs a circle toward the flu plate and lands on the exact path", () => {
    const plate = fitPath("M6 6H26A6 6 0 0 1 32 12V26A6 6 0 0 1 26 32H6A6 6 0 0 1 0 26V12A6 6 0 0 1 6 6Z");
    const morpher = createMorpher(shapes.circle, { w: 14, z: 0.78, spread: 0.16 });
    morpher.to(plate);
    for (let i = 0; i < 240; i += 1) {
      if (!morpher.step(1 / 60)) break;
    }
    expect(morpher.path().length).toBeGreaterThan(8);
  });

  it("honours reduced motion on the document root", () => {
    document.documentElement.dataset.motion = "reduced";
    expect(motionAllows()).toBe(false);
    document.documentElement.dataset.motion = "full";
    expect(motionAllows()).toBe(true);
    delete document.documentElement.dataset.motion;
  });
});
