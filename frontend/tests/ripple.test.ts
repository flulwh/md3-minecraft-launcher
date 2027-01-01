// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { findRippleHost, rippleGeometry } from "../src/interaction/ripple";

describe("material ripple", () => {
  it("covers the farthest corner from the pointer", () => {
    const geometry = rippleGeometry({ left: 0, top: 0, width: 100, height: 40 }, 10, 20);
    expect(geometry.x).toBe(10);
    expect(geometry.y).toBe(20);
    expect(geometry.size).toBeCloseTo(Math.hypot(90, 20) * 2);
  });

  it("ignores disabled hosts", () => {
    const button = document.createElement("button");
    button.disabled = true;
    document.body.append(button);
    expect(findRippleHost(button)).toBeNull();
    button.remove();
  });
});
