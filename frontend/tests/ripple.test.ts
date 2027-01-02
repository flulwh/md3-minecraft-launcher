// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { bindFluid } from "../src/fluid/bindFluid";

describe("removed effects", () => {
  it("adds no ripple, glow or flowing pill layers", () => {
    document.body.innerHTML = '<main class="fk-main"><nav class="fk-topnav"><button>go</button></nav></main>';
    const stop = bindFluid();
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 20, clientY: 20 }));
    document.querySelector("button")!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(document.querySelector(".md-ripple, .space-glow, .fk-flow-pill")).toBeNull();
    stop();
    expect(document.documentElement.dataset.fluidReady).toBeUndefined();
    document.body.innerHTML = "";
  });
});
