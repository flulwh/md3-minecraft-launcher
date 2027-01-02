// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SPRING_EASE, popInFrames, popOutFrames } from "../src/fluid/compositor";
import { enterPage, leaveDuration, leavePage } from "../src/fluid/pageFlow";

const scaleOf = (frame: Keyframe | undefined) => Number(/scale\(([\d.]+)\)/.exec(String(frame?.transform))?.[1]);

afterEach(() => {
  delete document.documentElement.dataset.pzAnim;
  document.documentElement.style.removeProperty("--pz-anim-speed");
  document.body.innerHTML = "";
});

describe("page pop motion", () => {
  it("settles without overshoot and only touches transform and opacity", () => {
    const frames = popInFrames("smooth", 0.04, 0.3);
    expect(frames).toHaveLength(2);
    expect(scaleOf(frames[0])).toBeLessThan(1);
    expect(scaleOf(frames[0])).toBeGreaterThanOrEqual(0.97);
    expect(scaleOf(frames[1])).toBe(1);
    const stops = [...SPRING_EASE.matchAll(/([\d.]+) [\d.]+%/g)].map((m) => Number(m[1]));
    expect(stops[0]).toBe(0);
    expect(stops.at(-1)).toBe(1);
    expect(stops.every((v, i) => v <= 1 && (i === 0 || v >= stops[i - 1]!))).toBe(true);
    for (const frame of [...frames, ...popOutFrames("smooth")]) {
      expect(scaleOf(frame)).toBeLessThanOrEqual(1);
      expect(Object.keys(frame).every((key) => ["opacity", "transform", "offset", "easing"].includes(key))).toBe(true);
      expect(String(frame.transform)).not.toMatch(/rotate|translate3d|perspective/);
    }
  });

  it("supports plain pop and fade styles", () => {
    expect(popInFrames("pop")).toHaveLength(2);
    expect(popInFrames("fade").every((frame) => frame.transform === undefined)).toBe(true);
    expect(popOutFrames("fade").at(-1)).toEqual({ opacity: 0 });
  });

  it("animates the keep-alive host and skips motion when it is off", () => {
    const host = document.createElement("div");
    host.className = "keep-alive-page";
    const inner = host.appendChild(document.createElement("div"));
    document.body.append(host);
    const animate = vi.fn(() => ({ cancel: vi.fn() }));
    host.animate = animate as unknown as HTMLElement["animate"];

    enterPage(inner, false);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(leaveDuration()).toBe(120);
    document.documentElement.style.setProperty("--pz-anim-speed", "2");
    expect(leaveDuration()).toBe(60);

    document.documentElement.dataset.pzAnim = "off";
    expect(leavePage(host)).toBeUndefined();
    expect(leaveDuration()).toBe(0);
  });
});
