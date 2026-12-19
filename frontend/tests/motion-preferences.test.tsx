// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MotionProvider } from "../src/motion/MotionProvider";
import { useMotionPreferences } from "../src/motion/useMotionPreferences";
import { uiStore } from "../src/stores/uiStore";

function ReadPreference() {
  const { effective } = useMotionPreferences();
  return <span>{effective}</span>;
}
afterEach(() => { cleanup(); uiStore.getState().setMotionPreference("balanced"); });

describe("motion preference provider", () => {
  it("responds to app and live system preference changes and cleans up", () => {
    let systemReduced = false;
    const listeners = new Set<() => void>();
    Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({
      get matches() { return systemReduced; },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    }) });
    uiStore.getState().setMotionPreference("full");
    const { unmount } = render(<MotionProvider><ReadPreference /></MotionProvider>);
    expect(screen.getByText("full")).toBeTruthy();
    expect(document.documentElement.dataset.motion).toBe("full");
    act(() => { systemReduced = true; for (const fn of listeners) fn(); });
    expect(screen.getByText("reduced")).toBeTruthy();
    expect(document.documentElement.dataset.motion).toBe("reduced");
    act(() => uiStore.getState().setMotionPreference("off"));
    expect(screen.getByText("off")).toBeTruthy();
    unmount();
    expect(listeners.size).toBe(0);
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });
});
