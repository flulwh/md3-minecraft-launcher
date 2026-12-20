import { FONT_STACK, MOTION, RADIUS } from "./tokens";

export type ThemeMode = "light" | "dark";
export type FabricPalette = Record<string, any> & { mode: ThemeMode; primary: Record<string, string>; secondary: Record<string, string>; error: Record<string, string>; success: Record<string, string>; warning: Record<string, string>; info: Record<string, string>; background: Record<string, string>; text: Record<string, string>; };
export type FabricTheme = { palette: FabricPalette; typography: Record<string, any>; shape: { borderRadius: number }; transitions: { duration: Record<string, number>; easing: Record<string, string> }; components: Record<string, any>; };
export const pal = (theme: FabricTheme): FabricPalette => theme.palette;

const typography = { fontFamily: FONT_STACK, h1: { fontSize: "2rem", fontWeight: 600, lineHeight: 1.2 }, h2: { fontSize: "1.75rem", fontWeight: 600, lineHeight: 1.25 }, h3: { fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.3 }, body1: { fontSize: "0.9375rem", lineHeight: 1.55 }, body2: { fontSize: "0.875rem", lineHeight: 1.5 }, button: { textTransform: "none", fontWeight: 500 }, caption: { fontSize: "0.8125rem", lineHeight: 1.4 } };

const colors = {
  light: {
    primary: { main: "#1e1e1e", light: "#ffffff", dark: "#111111", contrastText: "#ffffff", container: "#f0f0f0", onContainer: "#1e1e1e" },
    secondary: { main: "#737373", light: "#a3a3a3", dark: "#525252", contrastText: "#ffffff", container: "#e8e8e8", onContainer: "#1e1e1e" },
    error: { main: "#e7000b", light: "#ff4d56", dark: "#b80008", contrastText: "#ffffff", container: "#ffe4e6", onContainer: "#7f1d1d" },
    success: { main: "#16a34a", light: "#4ade80", dark: "#15803d", contrastText: "#ffffff", container: "#dcfce7", onContainer: "#052e16" },
    warning: { main: "#b7791f", light: "#d69e2e", dark: "#8c5a0a", contrastText: "#ffffff", container: "#fef3c7", onContainer: "#78350f" },
    info: { main: "#2563eb", light: "#60a5fa", dark: "#1d4ed8", contrastText: "#ffffff", container: "#dbeafe", onContainer: "#1e3a8a" },
    action: { active: "#1e1e1e", hover: "rgba(30, 30, 30, 0.04)", selected: "rgba(30, 30, 30, 0.08)", focus: "rgba(30, 30, 30, 0.12)", disabled: "rgba(30, 30, 30, 0.38)", disabledBackground: "rgba(30, 30, 30, 0.12)" },
  },
  dark: {
    primary: { main: "#e0e0e0", light: "#ffffff", dark: "#b3b3b3", contrastText: "#111111", container: "#2a2a2a", onContainer: "#e0e0e0" },
    secondary: { main: "#8c8c8c", light: "#b8b8b8", dark: "#666666", contrastText: "#111111", container: "#343434", onContainer: "#e0e0e0" },
    error: { main: "#ff7a7a", light: "#ffaaaa", dark: "#e65555", contrastText: "#2b0f0f", container: "#5a2525", onContainer: "#ffb0b0" },
    success: { main: "#74d39b", light: "#a5e5be", dark: "#4aaf76", contrastText: "#0b2415", container: "#214d35", onContainer: "#a5e5be" },
    warning: { main: "#f5b942", light: "#ffd47d", dark: "#b9821e", contrastText: "#2b2108", container: "#594414", onContainer: "#ffe5a8" },
    info: { main: "#74b9ff", light: "#a8d2ff", dark: "#3b82d0", contrastText: "#10243a", container: "#1e3b5a", onContainer: "#b8dcff" },
    action: { active: "#e0e0e0", hover: "rgba(224, 224, 224, 0.08)", selected: "rgba(224, 224, 224, 0.16)", focus: "rgba(224, 224, 224, 0.12)", disabled: "rgba(224, 224, 224, 0.38)", disabledBackground: "rgba(224, 224, 224, 0.12)" },
  },
} as const;

function buildTheme(mode: ThemeMode): FabricTheme {
  const palette = { ...colors[mode], mode, background: { default: "var(--fabric-page)", paper: "var(--fabric-surface)" }, surfaceContainerLowest: "var(--fabric-page)", surfaceContainerLow: "var(--fabric-panel)", surfaceContainer: "var(--fabric-raised)", surfaceContainerHigh: "var(--fabric-raised-hi)", surfaceContainerHighest: "var(--fabric-raised-press)", outline: "var(--fabric-line-hi)", outlineVariant: "var(--fabric-line)", divider: "var(--fabric-line)", text: { primary: "var(--fabric-text)", secondary: "var(--fabric-text-mid)", disabled: "var(--fabric-text-dim)" } } as FabricPalette;
  return { palette, typography, shape: { borderRadius: RADIUS.md }, transitions: { duration: { short: MOTION.short, standard: MOTION.std, complex: MOTION.long }, easing: { easeInOut: MOTION.easing, easeOut: MOTION.decel } }, components: {} };
}

export const lightTheme = buildTheme("light");
export const darkTheme = buildTheme("dark");
export const createAppTheme = (mode: ThemeMode = "light"): FabricTheme => mode === "dark" ? darkTheme : lightTheme;
export const theme = lightTheme;