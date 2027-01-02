/**
 * 少量小控件用的 Chromium backdrop 折射。
 * 斜面曲线与灰度双通道位移思路改编自 Glisse (https://github.com/0kzh/glisse)
 * MIT License, Copyright (c) 2026 Kelvin Zhang. 完整许可证见 public/licenses/GLISSE_LICENSE.txt。
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_ACTIVE = 3;      // 同屏最多 3 个折射控件
const MAX_AREA = 40_000;   // 单个控件面积上限（CSS px²）
const MAX_CACHE = 16;
const SETTLE_MS = 150;

// 斯涅尔定律 + 超椭圆斜面，折射率 1.5，256 项查找表。
const BEZEL = (() => {
  const out = new Float32Array(256);
  let most = 0;
  for (let i = 0; i < 256; i++) {
    const t = Math.max(0.004, i / 255);
    const s = (1 - (1 - t) ** 4) ** 0.25;
    const inc = Math.atan((1 - t) ** 3 / s ** 3);
    const ref = Math.asin(Math.sin(inc) / 1.5);
    const v = Math.tan(inc - ref) * (0.6 + s);
    out[i] = v;
    most = Math.max(most, v);
  }
  return out.map((v) => v / most);
})();

function svg(name: string, attrs: Record<string, string | number>, ...kids: SVGElement[]): SVGElement {
  const el = document.createElementNS(SVG_NS, name) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
}

let defs: SVGElement | undefined;
function container(): SVGElement {
  if (defs?.isConnected) return defs;
  const root = svg("svg", { width: 0, height: 0, "aria-hidden": "true" });
  root.style.cssText = "position:absolute;pointer-events:none"; // 不能用 display:none
  defs = svg("defs", {});
  root.append(defs);
  document.body.append(root);
  return defs;
}

/** 生成横向、纵向两张灰度位移图。128 为不动，值越大越向右/下取样。 */
function drawMaps(w: number, h: number, r: number, depth: number): [string, string] | null {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const mx = ctx.createImageData(w, h);
  const my = ctx.createImageData(w, h);
  const hw = w / 2, hh = h / 2;
  const round = Math.min(Math.max(r, depth), hw, hh);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const x = col + 0.5 - hw, y = row + 0.5 - hh;
      const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r;
      const inside = r - (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0));
      let dx = 0, dy = 0;
      if (inside > 0 && inside < depth) {
        const a = BEZEL[Math.round((inside / depth) * 255)]!;
        const rx = Math.abs(x) - hw + round, ry = Math.abs(y) - hh + round;
        if (rx > 0 && ry > 0) {
          const len = Math.hypot(rx, ry);
          dx = (Math.sign(x) * rx * a) / len;
          dy = (Math.sign(y) * ry * a) / len;
        } else if (rx > ry) dx = Math.sign(x) * a;
        else dy = Math.sign(y) * a;
      }
      const i = (row * w + col) * 4;
      const vx = Math.round((0.5 - 0.5 * dx) * 255);
      const vy = Math.round((0.5 - 0.5 * dy) * 255);
      mx.data[i] = mx.data[i + 1] = mx.data[i + 2] = vx;
      my.data[i] = my.data[i + 1] = my.data[i + 2] = vy;
      mx.data[i + 3] = my.data[i + 3] = 255;
    }
  }
  const png = (img: ImageData) => { ctx.putImageData(img, 0, 0); return canvas.toDataURL(); };
  return [png(mx), png(my)];
}

const cache = new Map<string, { id: string; node: SVGElement; users: number }>();
let seq = 0;

function acquire(key: string, w: number, h: number, r: number, strength: number) {
  let hit = cache.get(key);
  if (!hit) {
    const depth = Math.min(Math.min(w, h) * 0.3, 24);
    const maps = drawMaps(w, h, r, depth);
    if (!maps) return null;
    const box = { x: 0, y: 0, width: w, height: h };
    const scale = depth * strength; // 实际最大位移 = scale / 2
    const half = (src: string, out: string) =>
      svg("feComponentTransfer", { in: src, result: out }, svg("feFuncA", { type: "linear", slope: 0, intercept: 0.5 }));
    const id = `lq-refract-${seq++}`;
    const node = svg("filter", { id, ...box, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" },
      svg("feImage", { ...box, href: maps[0], preserveAspectRatio: "none", result: "mx" }),
      svg("feImage", { ...box, href: maps[1], preserveAspectRatio: "none", result: "my" }),
      half("mx", "px"), half("my", "py"),
      svg("feDisplacementMap", { in: "SourceGraphic", in2: "px", scale, xChannelSelector: "R", yChannelSelector: "A", result: "bx" }),
      svg("feDisplacementMap", { in: "bx", in2: "py", scale, xChannelSelector: "A", yChannelSelector: "R" }),
    );
    container().append(node);
    hit = { id, node, users: 0 };
    cache.set(key, hit);
    for (const [k, v] of cache) {
      if (cache.size <= MAX_CACHE) break;
      if (!v.users && k !== key) { v.node.remove(); cache.delete(k); }
    }
  }
  hit.users++;
  return hit;
}

function allowed(el: HTMLElement): boolean {
  const d = document.documentElement.dataset;
  if (!/Chrom(?:e|ium)\//.test(navigator.userAgent)) return false;
  if (d.lqLow !== undefined || d.contrast === "high" || d.pzWallpaper === "off") return false;
  if (matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more)").matches) return false;
  if (el.parentElement?.closest(".lq")) return false; // 嵌套玻璃不折射
  const perf = d.pzPerf ?? "balanced", glass = d.pzGlass ?? "frosted";
  // Only two small controls on the home page use it, so balanced keeps it on.
  return perf !== "lite" && (glass === "crystal" || glass === "frosted");
}

const refreshers = new Set<() => void>();
const active = new Set<HTMLElement>();
let rootWatch: MutationObserver | undefined;

/** 给一个小控件挂上折射，返回清理函数。strength 为斜面宽度的倍数（Glisse 默认 2）。 */
export function attachRefraction(el: HTMLElement, strength = 2): () => void {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  let held: ReturnType<typeof acquire> = null;
  let current = "";
  let timer = 0;

  const release = () => {
    if (held) held.users--;
    held = null;
    current = "";
    active.delete(el);
    el.removeAttribute("data-lq-refract");
    el.style.removeProperty("--lq-filter");
  };

  const fit = () => {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h || w * h > MAX_AREA || !allowed(el) || (!active.has(el) && active.size >= MAX_ACTIVE)) return release();
    const raw = getComputedStyle(el).borderTopLeftRadius;
    const r = Math.round(Math.min(w / 2, h / 2, raw.endsWith("%") ? (Math.min(w, h) * parseFloat(raw)) / 100 : parseFloat(raw) || 0));
    const key = `${w}x${h}r${r}s${strength}`;
    if (key === current) return;
    release();
    held = acquire(key, w, h, r, strength);
    if (!held) return;
    current = key;
    active.add(el);
    el.style.setProperty("--lq-filter", `url("#${held.id}")`);
    el.setAttribute("data-lq-refract", "");
  };

  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(fit, SETTLE_MS); };
  const resize = new ResizeObserver(() => { release(); schedule(); }); // 尺寸变化期间先退回普通模糊
  resize.observe(el);
  schedule();

  refreshers.add(schedule);
  if (!rootWatch) {
    rootWatch = new MutationObserver(() => refreshers.forEach((f) => f()));
    rootWatch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-pz-perf", "data-pz-glass", "data-pz-wallpaper", "data-contrast", "data-lq-low", "style"],
    });
  }

  return () => {
    clearTimeout(timer);
    resize.disconnect();
    release();
    refreshers.delete(schedule);
    if (!refreshers.size) { rootWatch?.disconnect(); rootWatch = undefined; }
  };
}
