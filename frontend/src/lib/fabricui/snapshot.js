import { ClothDrop } from "./cloth-drop";

/**
 * snapshot.js — a picture of an element, drawn by the browser itself: its
 * real HTML and CSS (and the page's fonts, embedded) through an SVG
 * foreignObject, at the screen's pixel density, so the text on the cloth is
 * the text on the page. (ClothDrop makes its pictures the same way.)
 *
 *   const cv = await snapshot(el, root, { drop, style, height });
 *   el      what to draw, laid out as it is now (its own transform left out)
 *   root    the component's root: its classes, theme and the elements around
 *           it are carried into the picture, so its CSS matches as on the page
 *   drop    attributes to leave off the copy (a state that hides it, say)
 *   style   extra inline CSS for the copy (a background, a variable)
 *   height  draw only this much of it, from the top (a long list's first screen)
 * Returns a power-of-two canvas (so it can be mipmapped) with the picture in
 * its top-left corner: cv.scale is its pixels per CSS px, cv.cw × cv.ch the
 * picture's size in pixels.
 */
export async function snapshot(el, root, { drop = [], style = "", height } = {}) {
  const fontCss = await ClothDrop.fontCss();
  const W = el.offsetWidth, H = Math.max(1, Math.min(height ?? Infinity, el.offsetHeight)), dpr = ClothDrop.density(W, H);
  const css = [...document.styleSheets].map(sh => {
    try { return [...sh.cssRules].map(r => r.cssText).join("\n"); } catch { return ""; }
  }).join("\n");
  const clone = el.cloneNode(true);
  for (const a of ["id", ...drop]) clone.removeAttribute(a);
  clone.setAttribute("style", `margin:0;visibility:visible;opacity:1;position:relative;inset:auto;transform:none;overflow:hidden;` +
    `width:${W}px;height:${H}px;min-width:0;min-height:0;max-width:none;max-height:none;${style}`);
  const html = new XMLSerializer().serializeToString(clone);
  const rs = getComputedStyle(root);
  const inherit = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color",
    "-webkit-font-smoothing", "text-rendering", "font-feature-settings"]
    .map(p => `${p}:${rs.getPropertyValue(p)}`).join(";").replace(/"/g, "'");
  // the font variables as the page resolves them (next/font sets them on <html>, which
  // the picture doesn't have), so text set in a variable's font (font-mono) keeps its face
  const fontVars = [...rs].filter(p => p.startsWith("--font")).map(p => `${p}:${rs.getPropertyValue(p).trim()}`).join(";").replace(/"/g, "'");
  const xml = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const attr = t => xml(t).replace(/"/g, "&quot;");
  const scope = [...(root.closest(".fui")?.classList ?? ["fui"])].filter(c => c === "fui" || c.startsWith("fui-")).join(" ");
  // the elements around it, as boxless wrappers with their classes and data-* state
  const around = [];
  for (let a = root.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) around.unshift(a);
  const aroundOpen = around.map(a => `<div class="${attr(a.getAttribute("class") || "")}" ` +
    [...a.attributes].filter(at => at.name.startsWith("data-")).map(at => `${at.name}="${attr(at.value)}"`).join(" ") +
    ` style="display:contents">`).join("");
  const theme = root.closest("[data-theme]")?.getAttribute("data-theme");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W * dpr}" height="${H * dpr}">` +
    `<foreignObject width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" class="${scope}" ${theme ? `data-theme="${attr(theme)}" ` : ""}style="display:block;margin:0;padding:0;width:${W}px;height:${H}px">` + aroundOpen +
    // the root's classes, for its CSS, but none of its own box (border, shadow, background, an edge drawn over it)
    `<div class="${attr(root.className)}" data-fui-snapshot="" style="display:block;position:relative;left:0;top:0;margin:0;padding:0;border:0;border-radius:0;box-shadow:none;background:none;overflow:visible;transform:none;width:${W}px;height:${H}px;zoom:${dpr};${inherit};${fontVars}">` +
    `<style>${xml(fontCss + "\n" + css)}\n* { animation: none !important; transition: none !important; }\n[data-fui-snapshot]::before, [data-fui-snapshot]::after { display: none !important; }</style>` +
    html.replace(/^<[a-z]+ xmlns="http:\/\/www.w3.org\/1999\/xhtml"/, m => m.replace(/ xmlns="[^"]*"/, "")) +
    `</div>` + "</div>".repeat(around.length) + `</div></foreignObject></svg>`;
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = () => rej(new Error("snapshot failed"));
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
  const cw = Math.ceil(W * dpr), ch = Math.ceil(H * dpr), pow2 = v => 2 ** Math.ceil(Math.log2(Math.max(1, v)));
  const cv = document.createElement("canvas");
  cv.width = pow2(cw); cv.height = pow2(ch);
  cv.scale = dpr; cv.cw = W * dpr; cv.ch = H * dpr;
  const g = cv.getContext("2d", { willReadFrequently: true });
  // the embedded font can land after the image: redraw until two draws match
  const sig = () => {
    const d = g.getImageData(0, 0, cw, ch).data;
    let a = 0, b = 0;
    for (let i = 0; i < d.length; i += 16) { a = (a + d[i]) % 65521; b = (b + a) % 65521; }
    return a * 65536 + b;
  };
  let last = -1;
  for (let i = 0; i < 12; i++) {
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0);
    const now = sig();
    if (i > 0 && now === last) break;
    last = now;
    await new Promise(r => setTimeout(r, 50));
  }
  return cv;
}
