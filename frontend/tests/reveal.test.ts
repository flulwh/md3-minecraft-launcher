// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bindReveal } from "../src/fluid/reveal";

const calls: Array<{ el: Element; frames: Keyframe[] }> = [];
let stop: () => void;
let page: HTMLElement;
const flush = () => new Promise((r) => setTimeout(r, 0));
const make = (cls: string) => { const el = document.createElement("div"); el.className = cls; return el; };

beforeEach(() => {
  calls.length = 0;
  Element.prototype.animate = function (this: Element, frames: Keyframe[] | PropertyIndexedKeyframes | null) {
    calls.push({ el: this, frames: frames as Keyframe[] });
    return {} as Animation;
  };
  document.body.innerHTML = '<div data-motion-page=""><div class="page"><div class="host"></div></div></div>';
  page = document.querySelector(".host")!;
  stop = bindReveal();
});
afterEach(() => {
  stop();
  delete (Element.prototype as Partial<Element>).animate;
  delete document.documentElement.dataset.pzAnim;
  document.body.innerHTML = "";
});

describe("central reveal", () => {
  it("animates inserted content with opacity and a small offset only", async () => {
    const el = page.appendChild(make("panel"));
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.el).toBe(el);
    expect(Object.keys(calls[0]!.frames[0]!)).toEqual(["opacity", "translate"]);
  });

  it("leaves same-shape refreshes, text updates and logs still", async () => {
    const row = page.appendChild(make("row"));
    const log = page.appendChild(make("log-console"));
    await flush();
    calls.length = 0;
    row.replaceWith(make("row"));
    log.appendChild(make("log-line"));
    page.firstElementChild!.textContent = "42%";
    await flush();
    expect(calls).toHaveLength(0);
  });

  it("collapses large batches into one animation", async () => {
    for (let i = 0; i < 30; i++) page.appendChild(make("item"));
    await flush();
    expect(calls.map((c) => c.el)).toEqual([page]);
  });

  it("fades removed content out with an inert copy and cleans it up", async () => {
    const box = { left: 10, top: 20, width: 200, height: 40, right: 210, bottom: 60, x: 10, y: 20, toJSON() {} } as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(box);
    page.innerHTML = '<div class="row" id="r1" role="dialog"><button id="b1">x</button></div><div class="row"></div>';
    await flush();
    const row = page.firstElementChild!;
    row.querySelector("button")!.click();
    row.remove();
    await flush();
    const ghost = page.querySelector("[data-motion-ghost]")!;
    expect(ghost).toBeTruthy();
    expect(ghost.hasAttribute("inert")).toBe(true);
    expect(ghost.getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelector("[id], [role]")).toBeNull();
    await new Promise((r) => setTimeout(r, 200));
    expect(document.querySelector("[data-motion-ghost]")).toBeNull();
    vi.restoreAllMocks();
  });

  it("animates height for disclosures", async () => {
    const box = { left: 0, top: 0, width: 300, height: 120, right: 300, bottom: 120, x: 0, y: 0, toJSON() {} } as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(box);
    page.innerHTML = '<section><button aria-expanded="false">more</button></section>';
    await flush();
    calls.length = 0;
    const section = page.firstElementChild as HTMLElement;
    section.querySelector("button")!.click();
    const body = section.appendChild(make("body"));
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.el).toBe(body);
    expect(calls[0]!.frames[0]!.height).toBe("0px");
    vi.restoreAllMocks();
  });

  it("fades a virtual list once on load and ignores scrolling", async () => {
    const list = page.appendChild(make("dl-list__scroll"));
    await flush();
    expect(calls.map((c) => c.el)).toEqual([list]);
    calls.length = 0;
    for (let i = 0; i < 5; i++) list.appendChild(make(""));
    await flush();
    expect(calls.map((c) => c.el)).toEqual([list]);
    calls.length = 0;
    list.dispatchEvent(new Event("scroll"));
    list.appendChild(make(""));
    await flush();
    expect(calls).toHaveLength(0);
  });

  it("respects fade and off", async () => {
    document.documentElement.dataset.pzAnim = "fade";
    page.appendChild(make("a"));
    await flush();
    expect(calls[0]!.frames[0]).toEqual({ opacity: 0 });
    document.documentElement.dataset.pzAnim = "off";
    page.appendChild(make("b"));
    await flush();
    expect(calls).toHaveLength(1);
    vi.restoreAllMocks();
  });
});
