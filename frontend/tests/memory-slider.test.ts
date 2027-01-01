import { describe, expect, it } from "vitest";
import { sliderMarks, sliderMaxMb } from "../src/lib/memory";

describe("memory slider bounds", () => {
  it("lets a 32 GB machine assign 10 GB", () => {
    expect(sliderMaxMb(32768)).toBeGreaterThanOrEqual(10240);
    expect(sliderMaxMb(32768)).toBeGreaterThanOrEqual(10240);
    expect(sliderMarks(sliderMaxMb(32768)).length).toBeLessThanOrEqual(4);
  });

  it("keeps a stored 10 GB value selectable even before the snapshot arrives", () => {
    expect(sliderMaxMb(undefined, 10240)).toBeGreaterThanOrEqual(10240);
  });
});
