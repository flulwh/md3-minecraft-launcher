// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createRoot, createSignal } from "solid-js";
import { useAfterPaint } from "../src/hooks/useAfterPaint";

async function waitFrames(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

describe("useAfterPaint", () => {
  it("stays false until two animation frames after the page is active", async () => {
    await new Promise<void>((resolve, reject) => {
      createRoot((dispose) => {
        void (async () => {
          try {
            const [active, setActive] = createSignal(true);
            const ready = useAfterPaint(active);
            expect(ready()).toBe(false);
            await Promise.resolve();
            expect(ready()).toBe(false);
            await waitFrames(3);
            await new Promise((resolve) => setTimeout(resolve, 60));
            expect(ready()).toBe(true);
            setActive(false);
            expect(ready()).toBe(false);
            setActive(true);
            expect(ready()).toBe(true);
            dispose();
            resolve();
          } catch (error) {
            dispose();
            reject(error);
          }
        })();
      });
    });
  });
});
