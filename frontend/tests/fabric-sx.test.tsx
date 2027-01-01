// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "solid-js/web";
import { FabricSurface, sxToStyle } from "../src/ui/fabric-sx";

describe("Fabric sx engine", () => {
  it("keeps literal CSS values that contain dots", () => {
    const style = sxToStyle({
      backgroundImage: 'linear-gradient(90deg, rgba(0,0,0,.5), transparent), url("./images/flu-world.webp")',
      boxShadow: "0 1px 2px rgb(0 0 0 / .08)",
      letterSpacing: "-.04em",
      color: "text.secondary",
    });
    expect(style["background-image"]).toContain("flu-world.webp");
    expect(style["background-image"]).toContain("rgba(0,0,0,.5)");
    expect(style["box-shadow"]).toBe("0 1px 2px rgb(0 0 0 / .08)");
    expect(style["letter-spacing"]).toBe("-.04em");
    expect(style.color).toBe("var(--fabric-text-mid)");
  });

  it("keeps CSS variables on border radius values", () => {
    expect(sxToStyle({ borderRadius: "var(--fabric-radius-sm)" })["border-radius"]).toBe("var(--fabric-radius-sm)");
  });

  it("compiles nested selectors into a shared class rule", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const dispose = render(() => <FabricSurface sx={{ bgcolor: "#293e2d", "&:hover": { bgcolor: "#1b3020" }, "&.active": { color: "text.primary" } }}>x</FabricSurface>, host);
    const el = host.firstElementChild as HTMLElement;
    expect(el.style.backgroundColor).toBe("rgb(41, 62, 45)");
    expect(el.className).toMatch(/fabric-sx-[a-z0-9]+/);
    const css = Array.from(document.querySelectorAll("style[data-fabric-sx]")).map((sheet) => sheet.textContent ?? "").join("\n");
    expect(css).toContain(`.${el.className}:hover{background-color:#1b3020 !important}`);
    expect(css).toContain(`.${el.className}.active{color:var(--fabric-text) !important}`);
    dispose();
    host.remove();
  });
});
