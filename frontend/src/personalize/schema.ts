export const PAGES = ["home", "instances", "versions", "market", "multiplayer", "studio", "settings"] as const;
export type PageId = (typeof PAGES)[number];
export const PAGE_LABELS: Record<PageId, string> = {
  home: "主页", instances: "实例", versions: "游戏版本", market: "市场",
  multiplayer: "联机", studio: "工作室", settings: "设置",
};

export const WALLPAPER_MODES = ["page", "global", "slideshow", "gradient", "none"] as const;
export const FITS = ["cover", "contain", "fill"] as const;
export const EFFECTS = ["none", "drift", "petals", "stars", "snow", "fireflies", "aurora"] as const;
export const GLASS_MODES = ["off", "subtle", "frosted", "crystal"] as const;
export const ANIMS = ["off", "smooth", "pop", "fade"] as const;
export const HOVERS = ["none", "lift", "glow", "scale"] as const;
export const FONTS = ["default", "yahei", "dengxian", "song", "kai", "round", "mono"] as const;
export const PERF_MODES = ["quality", "balanced", "lite"] as const;

export type EffectId = (typeof EFFECTS)[number];
export type GlassMode = (typeof GLASS_MODES)[number];
export type FontId = (typeof FONTS)[number];

/** `auto` follows the page, `builtin:<page>` is a bundled image, `custom:<id>` lives in IndexedDB. */
export type WallpaperRef = string;

export interface PersonalizeConfig {
  preset: string;
  wallpaperMode: (typeof WALLPAPER_MODES)[number];
  globalWallpaper: WallpaperRef;
  pageWallpapers: Partial<Record<PageId, WallpaperRef>>;
  slideshow: WallpaperRef[];
  slideInterval: number;
  slideShuffle: boolean;
  bgBlur: number;
  dim: number;
  brightness: number;
  saturation: number;
  hue: number;
  fit: (typeof FITS)[number];
  vignette: number;
  effect: EffectId;
  effectIntensity: number;
  effectSpeed: number;
  pauseInGame: boolean;
  glass: GlassMode;
  glassBlur: number;
  glassOpacity: number;
  glassBorder: number;
  glassSaturate: number;
  radius: number;
  shadow: number;
  followAccent: boolean;
  accent: string;
  accent2: string;
  fontScale: number;
  density: number;
  font: FontId;
  anim: (typeof ANIMS)[number];
  animSpeed: number;
  hover: (typeof HOVERS)[number];
  perf: (typeof PERF_MODES)[number];
}

export const GLASS_DEFAULTS: Record<GlassMode, Pick<PersonalizeConfig, "glassBlur" | "glassOpacity" | "glassBorder" | "glassSaturate">> = {
  off: { glassBlur: 0, glassOpacity: 1, glassBorder: 0.5, glassSaturate: 1 },
  subtle: { glassBlur: 8, glassOpacity: 0.78, glassBorder: 0.4, glassSaturate: 1.1 },
  frosted: { glassBlur: 20, glassOpacity: 0.62, glassBorder: 0.5, glassSaturate: 1.2 },
  crystal: { glassBlur: 12, glassOpacity: 0.5, glassBorder: 0.8, glassSaturate: 1.4 },
};

export const DEFAULT_CONFIG: PersonalizeConfig = {
  preset: "dusk",
  wallpaperMode: "page",
  globalWallpaper: "builtin:home",
  pageWallpapers: {},
  slideshow: PAGES.map((page) => `builtin:${page}`),
  slideInterval: 30,
  slideShuffle: false,
  bgBlur: 0,
  dim: 0.06,
  brightness: 1,
  saturation: 1,
  hue: 0,
  fit: "cover",
  vignette: 0.15,
  effect: "fireflies",
  effectIntensity: 0.4,
  effectSpeed: 1,
  pauseInGame: true,
  glass: "frosted",
  ...GLASS_DEFAULTS.frosted,
  radius: 8,
  shadow: 0.4,
  followAccent: true,
  accent: "#0a6fd8",
  accent2: "#7fa6f5",
  fontScale: 1,
  density: 0.9,
  font: "default",
  anim: "smooth",
  animSpeed: 1,
  hover: "lift",
  perf: "balanced",
};

type NumberKey = { [K in keyof PersonalizeConfig]: PersonalizeConfig[K] extends number ? K : never }[keyof PersonalizeConfig];
type BoolKey = { [K in keyof PersonalizeConfig]: PersonalizeConfig[K] extends boolean ? K : never }[keyof PersonalizeConfig];
export type { NumberKey };

export const RANGES: Record<NumberKey, readonly [min: number, max: number, step: number]> = {
  slideInterval: [5, 600, 5],
  bgBlur: [0, 40, 1],
  dim: [0, 0.9, 0.01],
  brightness: [0.4, 1.6, 0.01],
  saturation: [0, 2, 0.01],
  hue: [-180, 180, 1],
  vignette: [0, 1, 0.01],
  effectIntensity: [0.1, 1, 0.05],
  effectSpeed: [0.25, 3, 0.05],
  glassBlur: [0, 48, 1],
  glassOpacity: [0.1, 1, 0.01],
  glassBorder: [0, 1, 0.05],
  glassSaturate: [0.5, 2.5, 0.05],
  radius: [0, 36, 1],
  shadow: [0, 1, 0.05],
  fontScale: [0.85, 1.3, 0.01],
  density: [0.75, 1.3, 0.05],
  animSpeed: [0.5, 2, 0.05],
};

const ENUMS = {
  wallpaperMode: WALLPAPER_MODES, fit: FITS, effect: EFFECTS, glass: GLASS_MODES,
  font: FONTS, anim: ANIMS, hover: HOVERS, perf: PERF_MODES,
} as const;
const BOOLS: BoolKey[] = ["slideShuffle", "pauseInGame", "followAccent"];
const COLORS = ["accent", "accent2"] as const;

export const MAX_SLIDES = 30;
export const MAX_PROFILES = 20;
export const MAX_IMPORT_CHARS = 512 * 1024;
export const EXPORT_KIND = "flu-personalize";

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Record<string, unknown>, k: string): unknown =>
  Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;

export const isPage = (v: unknown): v is PageId => (PAGES as readonly unknown[]).includes(v);
export const isId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
export function isWallpaperRef(v: unknown): v is WallpaperRef {
  if (typeof v !== "string") return false;
  if (v === "auto") return true;
  if (v.startsWith("builtin:")) return isPage(v.slice(8));
  return v.startsWith("custom:") && isId(v.slice(7));
}
export const isColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
export const cleanName = (v: unknown): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40) : "";

export function cloneConfig(config: PersonalizeConfig): PersonalizeConfig {
  return { ...config, pageWallpapers: { ...config.pageWallpapers }, slideshow: [...config.slideshow] };
}

/**
 * Builds a config from untrusted input. Only known keys survive.
 * `issues` lists every present-but-invalid field; lenient callers ignore it.
 */
export function sanitizeConfig(input: unknown): { config: PersonalizeConfig; issues: string[] } {
  const config = cloneConfig(DEFAULT_CONFIG);
  const issues: string[] = [];
  if (!isRecord(input)) return { config, issues: ["config"] };
  const out = config as unknown as Record<string, unknown>;
  const take = (key: string, valid: (v: unknown) => boolean, map: (v: any) => unknown = (v) => v) => {
    const v = own(input, key);
    if (v === undefined) return;
    if (valid(v)) out[key] = map(v);
    else issues.push(key);
  };

  take("preset", isId);
  // "bounce" came from older builds; saved profiles and exports still carry it.
  const legacyBounce = own(input, "anim") === "bounce";
  for (const [key, values] of Object.entries(ENUMS)) {
    if (key === "anim" && legacyBounce) config.anim = "smooth";
    else take(key, (v) => (values as readonly unknown[]).includes(v));
  }
  for (const key of BOOLS) take(key, (v) => typeof v === "boolean");
  for (const key of COLORS) take(key, isColor, (v: string) => v.toLowerCase());
  for (const [key, [min, max]] of Object.entries(RANGES)) {
    const v = own(input, key);
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v)) { issues.push(key); continue; }
    if (v < min || v > max) issues.push(key);
    out[key] = Math.min(max, Math.max(min, v));
  }
  if (legacyBounce && config.preset === "dusk") {
    if (config.glass === "frosted" && config.glassBlur === 16 && config.glassOpacity === 0.52 && config.glassSaturate === 1.4) Object.assign(config, GLASS_DEFAULTS.frosted);
    if (config.radius === 14) config.radius = DEFAULT_CONFIG.radius;
    if (config.shadow === 0.5) config.shadow = DEFAULT_CONFIG.shadow;
  }
  take("globalWallpaper", isWallpaperRef);
  take("slideshow", (v) => Array.isArray(v) && v.length <= MAX_SLIDES && v.every(isWallpaperRef), (v: string[]) => [...new Set(v)]);

  const pages = own(input, "pageWallpapers");
  if (pages !== undefined) {
    if (!isRecord(pages)) issues.push("pageWallpapers");
    else for (const [page, ref] of Object.entries(pages)) {
      if (isPage(page) && isWallpaperRef(ref)) config.pageWallpapers[page] = ref;
      else issues.push(`pageWallpapers.${page.slice(0, 20)}`);
    }
  }
  return { config, issues };
}

/** Stored configs written before the compact scale carry no revision mark. */
export const SCALE_REVISION = 2;
export function migrateScale(input: unknown): unknown {
  if (!isRecord(input) || own(input, "scaleRevision") === SCALE_REVISION) return input;
  const next = { ...input };
  const preset = own(input, "preset") ?? "dusk";
  if (preset === "dusk" || preset === "custom") {
    if (next.radius === 12 || next.radius === 14) next.radius = DEFAULT_CONFIG.radius;
    if (next.density === 1) next.density = DEFAULT_CONFIG.density;
  } else if (preset === "minimal" && next.radius === 12) next.radius = DEFAULT_CONFIG.radius;
  if (preset !== "dusk" && preset !== "custom" && next.density === 1) next.density = DEFAULT_CONFIG.density;
  return next;
}

/** Replaces the dormant default seed only; a color the user applied is kept. */
export const ACCENT_REVISION = 1;
export function migrateAccent(input: unknown): unknown {
  if (!isRecord(input) || own(input, "accentRevision") === ACCENT_REVISION) return input;
  if (own(input, "followAccent") === false || own(input, "accent") !== "#8f8cf5") return input;
  return { ...input, accent: DEFAULT_CONFIG.accent };
}

export interface Profile { id: string; name: string; config: PersonalizeConfig }

export function sanitizeProfiles(input: unknown): { profiles: Profile[]; issues: string[] } {
  const profiles: Profile[] = [];
  const issues: string[] = [];
  if (!Array.isArray(input)) return { profiles, issues: ["profiles"] };
  if (input.length > MAX_PROFILES) issues.push("profiles");
  for (const item of input.slice(0, MAX_PROFILES)) {
    const name = isRecord(item) ? cleanName(own(item, "name")) : "";
    const id = isRecord(item) ? own(item, "id") : undefined;
    if (!isRecord(item) || !name || !isId(id) || profiles.some((p) => p.id === id)) { issues.push("profiles"); continue; }
    const result = sanitizeConfig(own(item, "config"));
    issues.push(...result.issues.map((i) => `profiles.${i}`));
    if (result.issues.length === 0) profiles.push({ id, name, config: result.config });
  }
  return { profiles, issues };
}

export function serializeExport(config: PersonalizeConfig, profiles: Profile[]): string {
  return JSON.stringify({ kind: EXPORT_KIND, version: 1, config, profiles }, null, 2);
}

export type ImportResult = { ok: true; config: PersonalizeConfig; profiles: Profile[] } | { ok: false; error: string };

export function parseImport(text: string): ImportResult {
  if (text.length > MAX_IMPORT_CHARS) return { ok: false, error: "文件过大，上限为 512 KB" };
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { ok: false, error: "不是有效的 JSON 文件" }; }
  if (!isRecord(data) || own(data, "kind") !== EXPORT_KIND) return { ok: false, error: "这不是个性化主题配置文件" };
  if (own(data, "version") !== 1) return { ok: false, error: "不支持该配置文件的版本" };
  const main = sanitizeConfig(own(data, "config"));
  const rawProfiles = own(data, "profiles");
  const extra = rawProfiles === undefined ? { profiles: [], issues: [] } : sanitizeProfiles(rawProfiles);
  const issues = [...main.issues, ...extra.issues];
  if (issues.length) return { ok: false, error: `配置包含无效字段：${[...new Set(issues)].slice(0, 4).join("、")}` };
  return { ok: true, config: main.config, profiles: extra.profiles };
}
