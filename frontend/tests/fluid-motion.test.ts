// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { motionAllows, motionDuration, popStyle } from "../src/fluid/prefs";

describe("motion runtime", () => {
  it("honours reduced motion on the document root", () => {
    document.documentElement.dataset.motion = "reduced";
    expect(motionAllows()).toBe(false);
    document.documentElement.dataset.motion = "full";
    expect(motionAllows()).toBe(true);
    delete document.documentElement.dataset.motion;
  });

  it("reads the personalization motion settings with fallbacks", () => {
    const root = document.documentElement;
    expect(popStyle()).toBe("smooth");
    root.dataset.pzAnim = "bounce";
    expect(popStyle()).toBe("smooth");
    expect(motionDuration(200)).toBe(200);
    root.dataset.pzAnim = "fade";
    expect(popStyle()).toBe("fade");
    root.dataset.pzAnim = "off";
    expect(motionAllows()).toBe(false);
    delete root.dataset.pzAnim;
  });
});
