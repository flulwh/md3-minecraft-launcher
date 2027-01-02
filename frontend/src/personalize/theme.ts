import type { FontId, PersonalizeConfig } from "./schema";

export type Mode = "light" | "dark";
type Rgb = [number, number, number];

export const FONT_STACKS: Record<Exclude<FontId, "default">, string> = {
  yahei: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  dengxian: 'DengXian, "等线", "Microsoft YaHei", sans-serif',
  song: '"Noto Serif SC", "Source Han Serif SC", SimSun, "宋体", serif',
  kai: 'KaiTi, STKaiti, "楷体", serif',
  round: 'YouYuan, "幼圆", "HarmonyOS Sans SC", "Microsoft YaHei", sans-serif',
  mono: '"Cascadia Mono", Consolas, "Microsoft YaHei", monospace',
};

const LEGACY_ACCENTS: Record<string, [string, string, string, string]> = {
  azure: ["#0060c8", "#6aaeff", "#4f6a85", "#a9bdd3"],
  sage: ["#2f6a34", "#a3d99b", "#2f6a5a", "#c9d9a0"], blue: ["#3d5f86", "#a8c7e8", "#4a55a0", "#b8c0f0"],
  amber: ["#8a5a1e", "#f0c08a", "#8a4a2a", "#f0b0a0"], rose: ["#965064", "#f0b0c0", "#7a4a8a", "#e0b0e0"],
  violet: ["#5a55a8", "#c4c2ec", "#62688f", "#c3c7dc"],
};

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb): string => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Rgb;
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Nudges a user color toward the readable range of the current mode. */
export function adaptAccent(hex: string, mode: Mode): string {
  const base = toRgb(hex);
  let out = hex;
  for (let t = 0.08; t <= 1; t += 0.08) {
    const l = luminance(out);
    if (mode === "dark" ? l >= 0.32 : l <= 0.18) break;
    out = toHex(mix(base, mode === "dark" ? WHITE : BLACK, t));
  }
  return out;
}

const rgba = (c: Rgb, a: number) => `rgba(${c.map(Math.round).join(", ")}, ${+a.toFixed(3)})`;

export interface ThemeContext { mode: Mode; legacyAccent?: string; reducedMotion?: boolean; highContrast?: boolean }

export function computeTheme(c: PersonalizeConfig, ctx: ThemeContext): { vars: Record<string, string>; attrs: Record<string, string> } {
  const dark = ctx.mode === "dark";
  const lite = c.perf === "lite";
  const legacy = LEGACY_ACCENTS[ctx.legacyAccent ?? "azure"] ?? LEGACY_ACCENTS.azure!;
  const accent = c.followAccent ? legacy[dark ? 1 : 0] : adaptAccent(c.accent, ctx.mode);
  const accent2 = c.followAccent ? legacy[dark ? 3 : 2] : adaptAccent(c.accent2, ctx.mode);

  const solid = c.glass === "off" || lite || !!ctx.highContrast;
  // Neutral glass: pure white in light mode, graphite in dark mode, no accent tint.
  const surface: Rgb = dark ? [32, 32, 34] : WHITE;
  const opacity = solid ? 1 : dark ? c.glassOpacity : Math.min(1, 0.2 + c.glassOpacity * 0.8);
  const blur = solid ? 0 : c.perf === "balanced" ? Math.min(c.glassBlur, 28) : c.glassBlur;
  const border = ctx.highContrast
    ? (dark ? "rgba(255, 255, 255, 0.7)" : "rgba(0, 0, 0, 0.7)")
    : dark
      ? rgba(WHITE, c.glassBorder * 0.28)
      : solid || c.glass === "subtle" ? rgba(BLACK, c.glassBorder * 0.22) : rgba(WHITE, Math.min(1, c.glassBorder * 1.1));
  const s = c.shadow;
  const shadow = s <= 0 ? "none"
    : dark
      ? `0 ${Math.round(2 + s * 12)}px ${Math.round(6 + s * 36)}px ${rgba(BLACK, s * 0.5)}`
      : `0 0 0 0.5px ${rgba(BLACK, 0.1)}, 0 ${Math.round(2 + s * 12)}px ${Math.round(6 + s * 36)}px ${rgba(BLACK, s * 0.3)}`;

  const vars: Record<string, string> = {
    "--pz-glass-bg": rgba(surface, opacity),
    "--pz-glass-border": border,
    "--pz-glass-blur": `${blur}px`,
    "--pz-glass-saturate": `${Math.round((solid ? 1 : c.glassSaturate) * 100)}%`,
    "--pz-radius": `${c.radius}px`,
    "--pz-accent": accent,
    "--pz-accent-2": accent2,
    "--pz-shadow": shadow,
    "--pz-font-scale": String(c.fontScale),
    "--pz-density": String(c.density),
    "--pz-anim-speed": String(c.animSpeed),
  };
  if (!c.followAccent) {
    const rgb = toRgb(accent);
    const on = luminance(accent) > 0.3 ? "#14161a" : "#ffffff";
    vars["--pz-on-accent"] = on;
    vars["--pz-accent-container"] = toHex(mix(rgb, dark ? [20, 22, 26] : WHITE, dark ? 0.65 : 0.8));
    vars["--pz-on-accent-container"] = toHex(mix(rgb, dark ? WHITE : BLACK, dark ? 0.6 : 0.65));
  }
  if (c.font !== "default") vars["--pz-font-family"] = FONT_STACKS[c.font];

  const still = lite || !!ctx.reducedMotion;
  return {
    vars,
    attrs: {
      "data-pz-glass": lite ? "off" : c.glass,
      "data-pz-anim": still ? "off" : (c.anim as string) === "bounce" ? "smooth" : c.anim,
      "data-pz-hover": still ? "none" : c.hover,
      "data-pz-perf": c.perf,
      "data-pz-accent": c.followAccent ? "follow" : "custom",
      "data-pz-font": c.font,
      "data-pz-wallpaper": c.wallpaperMode === "none" ? "off" : "on",
    },
  };
}

const OPTIONAL = ["--pz-on-accent", "--pz-accent-container", "--pz-on-accent-container", "--pz-font-family"];

export function applyTheme(root: HTMLElement, c: PersonalizeConfig, ctx: ThemeContext): void {
  const { vars, attrs } = computeTheme(c, ctx);
  for (const key of OPTIONAL) if (!(key in vars)) root.style.removeProperty(key);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  for (const [k, v] of Object.entries(attrs)) if (root.getAttribute(k) !== v) root.setAttribute(k, v);
}
