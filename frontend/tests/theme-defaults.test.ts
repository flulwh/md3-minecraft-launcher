// @vitest-environment jsdom
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readWindowTheme, saveWindowTheme, windowBackground, WINDOW_BACKGROUND } from "../electron/window-theme";
import { DEFAULT_CONFIG, migrateAccent } from "../src/personalize/schema";
import { computeTheme } from "../src/personalize/theme";
import { DEFAULT_ACCENT, workspaceStore } from "../src/stores/workspaceStore";
import { uiStore } from "../src/stores/uiStore";
import { migrateThemeDefaults } from "../src/theme/migrateDefaults";

describe("default accent", () => {
  beforeEach(() => localStorage.clear());

  it("moves the saved previous default once and keeps a later choice", () => {
    localStorage.setItem("flu-dusk-defaults-v1", "1");
    workspaceStore.getState().setAccent("violet");
    migrateThemeDefaults();
    expect(workspaceStore.getState().accent).toBe(DEFAULT_ACCENT);
    expect(document.documentElement.dataset.accent).toBe(DEFAULT_ACCENT);
    workspaceStore.getState().setAccent("violet");
    migrateThemeDefaults();
    expect(workspaceStore.getState().accent).toBe("violet");
  });

  it("keeps other saved accents", () => {
    localStorage.setItem("flu-dusk-defaults-v1", "1");
    workspaceStore.getState().setAccent("sage");
    migrateThemeDefaults();
    expect(workspaceStore.getState().accent).toBe("sage");
  });

  it("only replaces the dormant personalization seed", () => {
    expect(migrateAccent({ followAccent: true, accent: "#8f8cf5" })).toMatchObject({ accent: DEFAULT_CONFIG.accent });
    expect(migrateAccent({ followAccent: false, accent: "#8f8cf5" })).toMatchObject({ accent: "#8f8cf5" });
    expect(computeTheme(DEFAULT_CONFIG, { mode: "light" }).vars["--pz-accent"]).toBe("#0060c8");
    expect(computeTheme(DEFAULT_CONFIG, { mode: "light", legacyAccent: "violet" }).vars["--pz-accent"]).toBe("#5a55a8");
  });
});

describe("window background", () => {
  let dir = "";
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "win-theme-")); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("defaults to light and remembers a valid mode only", () => {
    const file = path.join(dir, "t.json");
    expect(readWindowTheme(file)).toBe("light");
    expect(saveWindowTheme(file, "#ff0000")).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
    expect(saveWindowTheme(file, "dark")).toBe(true);
    expect(readWindowTheme(file)).toBe("dark");
    fs.writeFileSync(file, "null");
    expect(readWindowTheme(file)).toBe("light");
  });

  it("boots the page in the mode the store persisted", () => {
    const boot = fs.readFileSync(path.resolve(process.cwd(), "public/boot-theme.js"), "utf8");
    localStorage.setItem("flu-white-glass-v1", "1");
    uiStore.getState().setMode("dark");
    new Function(boot)();
    expect(document.documentElement.dataset.boot).toBe("dark");
    uiStore.getState().setMode("light");
    new Function(boot)();
    expect(document.documentElement.dataset.boot).toBe("light");
  });

  it("matches the boot colors in index.html", () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    expect(html).toContain(WINDOW_BACKGROUND.light);
    expect(html).toContain(WINDOW_BACKGROUND.dark);
    expect(windowBackground("system", true)).toBe(WINDOW_BACKGROUND.dark);
    expect(windowBackground("light", true)).toBe(WINDOW_BACKGROUND.light);
  });
});
