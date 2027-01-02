import fs from "node:fs";

export type WindowThemeMode = "light" | "dark" | "system";

/** Must match the boot colors in index.html. */
export const WINDOW_BACKGROUND = { light: "#ececee", dark: "#15132b" } as const;

export function isWindowThemeMode(value: unknown): value is WindowThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

export function readWindowTheme(file: string): WindowThemeMode {
  try {
    if (fs.statSync(file).size > 256) return "light";
    const mode = (JSON.parse(fs.readFileSync(file, "utf8")) as { mode?: unknown } | null)?.mode;
    return isWindowThemeMode(mode) ? mode : "light";
  } catch {
    return "light";
  }
}

/** Stores only the mode; the color itself is never taken from the renderer. */
export function saveWindowTheme(file: string, mode: unknown): mode is WindowThemeMode {
  if (!isWindowThemeMode(mode)) return false;
  try {
    if (!fs.existsSync(file) || readWindowTheme(file) !== mode) fs.writeFileSync(file, JSON.stringify({ mode }), "utf8");
  } catch {
    /* The next launch falls back to the default color. */
  }
  return true;
}

export function windowBackground(mode: WindowThemeMode, systemDark: boolean): string {
  return mode === "dark" || (mode === "system" && systemDark) ? WINDOW_BACKGROUND.dark : WINDOW_BACKGROUND.light;
}
