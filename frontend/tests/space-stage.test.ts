import { describe, expect, it } from "vitest";
import { flipDirection, routeRank, stationEntrance } from "../src/fluid/pageFlow";

describe("spatial page turn", () => {
  it("ranks the main routes in navigation order", () => {
    expect(routeRank("/")).toBeLessThan(routeRank("/instances"));
    expect(routeRank("/instances")).toBeLessThan(routeRank("/marketplace"));
    expect(routeRank("/instances/abc")).toBeGreaterThan(routeRank("/instances"));
  });

  it("flips forward when moving to a later route and back when returning", () => {
    expect(flipDirection("/", "/settings")).toBe(1);
    expect(flipDirection("/settings", "/")).toBe(-1);
    expect(flipDirection("/marketplace", "/marketplace/item/sodium")).toBe(1);
  });

  it("gives each station a three-stop entrance that overshoots before settling", () => {
    const routes = ["/", "/instances", "/marketplace", "/multiplayer", "/studio", "/settings", "/downloads", "/accounts", "/help"];
    const signatures = new Set<string>();
    for (const route of routes) {
      const frames = stationEntrance(route, false, 1);
      expect(frames).toHaveLength(3);
      expect(frames[0]?.opacity).toBe(0.35);
      expect(frames[2]?.transform).toContain("translate3d(0.0px, 0.0px, 0)");
      expect(String(frames[1]?.transform)).not.toBe(String(frames[2]?.transform));
      expect(String(frames[1]?.easing)).toContain("1.45");
      signatures.add(String(frames[0]?.transform));
    }
    expect(signatures.size).toBe(routes.length);
  });
});
