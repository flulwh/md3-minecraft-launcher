// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { bindKeepAliveMotion, KEEP_ALIVE_REVISIT_ATTR } from "../src/motion/keepAliveMotion";

describe("keep-alive motion", () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.getElementById("flu-keep-alive-motion")?.remove();
  });

  it("marks a page after it is hidden so a later show does not replay entrance motion", async () => {
    const stop = bindKeepAliveMotion();
    const page = document.createElement("div");
    page.className = "keep-alive-page";
    page.setAttribute("data-page-active", "");
    document.body.append(page);

    expect(page.hasAttribute(KEEP_ALIVE_REVISIT_ATTR)).toBe(false);

    page.hidden = true;
    page.removeAttribute("data-page-active");
    await Promise.resolve();
    expect(page.hasAttribute(KEEP_ALIVE_REVISIT_ATTR)).toBe(true);

    page.hidden = false;
    page.setAttribute("data-page-active", "");
    await Promise.resolve();
    expect(page.hasAttribute(KEEP_ALIVE_REVISIT_ATTR)).toBe(true);
    stop();
  });

  it("marks a visibility-hidden keep-alive page when it loses data-page-active", async () => {
    const stop = bindKeepAliveMotion();
    const page = document.createElement("div");
    page.className = "keep-alive-page";
    page.setAttribute("data-page-active", "");
    document.body.append(page);

    page.removeAttribute("data-page-active");
    page.setAttribute("aria-hidden", "true");
    await Promise.resolve();
    expect(page.hasAttribute(KEEP_ALIVE_REVISIT_ATTR)).toBe(true);
    stop();
  });

  it("does not mark a first visit that was never hidden", () => {
    const stop = bindKeepAliveMotion();
    const page = document.createElement("div");
    page.className = "keep-alive-page";
    page.setAttribute("data-page-active", "");
    document.body.append(page);
    expect(page.hasAttribute(KEEP_ALIVE_REVISIT_ATTR)).toBe(false);
    stop();
  });
});
