import { DEFAULT_CONFIG, GLASS_DEFAULTS, cloneConfig, type GlassMode, type PersonalizeConfig } from "./schema";

export interface Preset { id: string; name: string; hint: string; values: Partial<PersonalizeConfig> }

const glass = (mode: GlassMode) => ({ glass: mode, ...GLASS_DEFAULTS[mode] });

export const PRESETS: Preset[] = [
  { id: "dusk", name: "暮色", hint: "默认的黄昏与萤火", values: {} },
  { id: "sakura", name: "樱吹雪", hint: "飘落花瓣与柔粉", values: { ...glass("frosted"), followAccent: false, accent: "#e0709a", accent2: "#f2b36b", effect: "petals", effectIntensity: 0.6, radius: 24, anim: "smooth", hover: "scale", font: "round", wallpaperMode: "global", globalWallpaper: "builtin:home", hue: 35, brightness: 1.15 } },
  { id: "starry", name: "星夜", hint: "深邃夜空与星光", values: { ...glass("crystal"), followAccent: false, accent: "#6f8cff", accent2: "#b07cff", effect: "stars", effectIntensity: 0.7, wallpaperMode: "gradient", dim: 0.15, vignette: 0.5, anim: "fade", hover: "glow" } },
  { id: "aurora", name: "极光", hint: "流动光带与通透玻璃", values: { ...glass("crystal"), followAccent: false, accent: "#2fbf9b", accent2: "#7a6cf0", effect: "aurora", effectIntensity: 0.7, wallpaperMode: "global", globalWallpaper: "builtin:multiplayer", hue: -70, dim: 0.35, anim: "pop", hover: "glow" } },
  { id: "winter", name: "初雪", hint: "清冷雪景与厚磨砂", values: { ...glass("frosted"), glassOpacity: 0.72, followAccent: false, accent: "#4a9fd8", accent2: "#8fb8d8", effect: "snow", effectIntensity: 0.6, saturation: 0.7, wallpaperMode: "global", globalWallpaper: "builtin:versions", hue: -45, brightness: 1.15 } },
  { id: "journey", name: "旅途", hint: "轮播全部风景", values: { ...glass("subtle"), followAccent: false, accent: "#d98a3a", accent2: "#5f9e6e", effect: "drift", wallpaperMode: "slideshow", slideShuffle: true, anim: "pop" } },
  { id: "ink", name: "水墨", hint: "低饱和与宋体", values: { ...glass("subtle"), followAccent: false, accent: "#b5473a", accent2: "#6b6b6b", effect: "none", saturation: 0.15, bgBlur: 4, radius: 6, shadow: 0.2, font: "song", hover: "none" } },
  { id: "minimal", name: "极简", hint: "无壁纸、低开销", values: { ...glass("off"), wallpaperMode: "none", effect: "none", anim: "off", hover: "none", perf: "lite", shadow: 0.2, vignette: 0 } },
];

/** Presets restyle the look but keep the user's layout, custom wallpapers and accessibility choices. */
export function applyPreset(current: PersonalizeConfig, preset: Preset): PersonalizeConfig {
  return {
    ...cloneConfig(DEFAULT_CONFIG),
    ...preset.values,
    preset: preset.id,
    pageWallpapers: { ...current.pageWallpapers },
    slideshow: [...current.slideshow],
    fontScale: current.fontScale,
    density: current.density,
    pauseInGame: current.pauseInGame,
  };
}
