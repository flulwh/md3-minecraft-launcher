// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { initPersonalize } from "../src/personalize/index";
import { Backdrop } from "../src/personalize/Backdrop";
import PersonalizePanel from "../src/personalize/PersonalizePanel";
import { particleCount } from "../src/personalize/effects";
import { MEDIA_LIMITS, addMedia, mediaList, mediaUrl, removeMedia, setMediaBackend, validateMedia, type MediaMeta } from "../src/personalize/media";
import { PRESETS, applyPreset } from "../src/personalize/presets";
import { effectsPaused } from "../src/personalize/runtime";
import { DEFAULT_CONFIG, parseImport, sanitizeConfig, serializeExport } from "../src/personalize/schema";
import * as store from "../src/personalize/store";
import { adaptAccent, computeTheme, luminance } from "../src/personalize/theme";
import { backdropFilter, builtinUrl, nextSlide, pageForRoute, resolveWallpaper } from "../src/personalize/wallpaper";
import { launchStore } from "../src/stores/launchStore";

const root = document.documentElement;
const tick = () => new Promise((r) => setTimeout(r, 0));
const wrap = (config: unknown, extra = {}) => JSON.stringify({ kind: "flu-personalize", version: 1, config, ...extra });

beforeEach(() => {
  localStorage.clear();
  store.reloadFromStorage();
  const data = new Map<string, { meta: MediaMeta; blob: Blob }>();
  setMediaBackend({
    list: async () => [...data.values()].map((d) => d.meta),
    get: async (id) => data.get(id)?.blob,
    put: async (meta, blob) => { data.set(meta.id, { meta, blob }); },
    remove: async (id) => { data.delete(id); },
  });
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  delete root.dataset.motion;
  root.dataset.theme = "light";
  launchStore.setState({ byInstance: {} });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("validation", () => {
  it("round-trips exports and accepts every preset", () => {
    const profiles = [{ id: "p1", name: "我的", config: DEFAULT_CONFIG }];
    expect(parseImport(serializeExport(DEFAULT_CONFIG, profiles))).toEqual({ ok: true, config: DEFAULT_CONFIG, profiles });
    for (const p of PRESETS) expect(sanitizeConfig(applyPreset(DEFAULT_CONFIG, p)).issues).toEqual([]);
  });
  it.each([
    "nope", "[]", "{}", "x".repeat(600_000), wrap({}, { version: 9 }), wrap(null),
    wrap({ accent: "red;background:url(x)" }), wrap({ globalWallpaper: "https://evil.test/a.png" }),
    wrap({ globalWallpaper: "builtin:../../x" }), wrap({ radius: 999 }), wrap({ radius: "4" }),
    wrap({ glass: "3d" }), wrap({ pageWallpapers: { evil: "auto" } }), wrap({}, { profiles: [{ id: "a" }] }),
  ])("rejects invalid import %#", (text) => { expect(parseImport(text).ok).toBe(false); });
  it("repairs corrupt stored data", () => {
    const { config } = sanitizeConfig(JSON.parse('{"radius":500,"anim":"x","__proto__":{"polluted":1},"extra":1}'));
    expect(config.radius).toBe(36);
    expect(config.anim).toBe(DEFAULT_CONFIG.anim);
    expect("extra" in config).toBe(false);
    localStorage.setItem(store.CONFIG_KEY, "{broken");
    store.reloadFromStorage();
    expect(store.config()).toEqual(DEFAULT_CONFIG);
  });
});

describe("theme contract", () => {
  it("writes every variable and attribute and follows the theme", async () => {
    initPersonalize();
    initPersonalize();
    for (const v of ["glass-bg", "glass-border", "glass-blur", "glass-saturate", "radius", "accent", "accent-2", "shadow", "font-scale", "density", "anim-speed"]) {
      expect(root.style.getPropertyValue(`--pz-${v}`)).not.toBe("");
    }
    expect(root.dataset.pzGlass).toBe("frosted");
    expect(root.dataset.pzAnim).toBe("smooth");
    expect(root.dataset.pzHover).toBe("lift");
    const light = root.style.getPropertyValue("--pz-glass-bg");
    root.dataset.theme = "dark";
    await tick();
    expect(root.style.getPropertyValue("--pz-glass-bg")).not.toBe(light);
    store.updateConfig({ radius: 8 });
    await tick();
    expect(root.style.getPropertyValue("--pz-radius")).toBe("8px");
  });
  it("disables costly features in lite mode and reduced motion", () => {
    const lite = computeTheme({ ...DEFAULT_CONFIG, perf: "lite" }, { mode: "dark" });
    expect(lite.vars["--pz-glass-blur"]).toBe("0px");
    expect(lite.attrs["data-pz-anim"]).toBe("off");
    expect(computeTheme(DEFAULT_CONFIG, { mode: "light", reducedMotion: true }).attrs["data-pz-hover"]).toBe("none");
    expect(backdropFilter({ ...DEFAULT_CONFIG, bgBlur: 5, perf: "lite" })).toBe("none");
    expect(backdropFilter({ ...DEFAULT_CONFIG, bgBlur: 5, hue: 10 })).toBe("blur(5px) hue-rotate(10deg)");
  });
  it("uses neutral white glass by default and keeps preset accents", () => {
    const { vars } = computeTheme(DEFAULT_CONFIG, { mode: "light" });
    expect(vars["--pz-glass-bg"]).toMatch(/^rgba\(255, 255, 255, 0\.\d+\)$/);
    expect(vars["--pz-glass-border"]).toMatch(/^rgba\(255, 255, 255, /);
    const sakura = computeTheme({ ...DEFAULT_CONFIG, followAccent: false, accent: "#e0709a" }, { mode: "light" });
    expect(sakura.vars["--pz-glass-bg"]).toBe(vars["--pz-glass-bg"]);
    expect(sakura.vars["--pz-accent"]).not.toBe(vars["--pz-accent"]);
  });
  it("migrates saved bounce motion and old glass defaults", () => {
    const saved = { ...DEFAULT_CONFIG, anim: "bounce", glassBlur: 16, glassOpacity: 0.52, glassSaturate: 1.4, radius: 14, shadow: 0.5 };
    expect(sanitizeConfig(saved)).toEqual({ config: DEFAULT_CONFIG, issues: [] });
    expect(sanitizeConfig({ preset: "custom", anim: "bounce", radius: 14 }).config).toMatchObject({ anim: "smooth", radius: 14 });
    expect(sanitizeConfig({ anim: "off" }).config.anim).toBe("off");
  });
  it("moves stored scale defaults to the compact scale once", () => {
    localStorage.setItem(store.CONFIG_KEY, JSON.stringify({ ...DEFAULT_CONFIG, radius: 12, density: 1 }));
    store.reloadFromStorage();
    expect(store.config()).toMatchObject({ radius: 8, density: 0.9 });
    store.updateConfig({ radius: 12, density: 1 });
    store.reloadFromStorage();
    expect(store.config()).toMatchObject({ radius: 12, density: 1 });
    localStorage.setItem(store.CONFIG_KEY, JSON.stringify({ preset: "custom", radius: 20, density: 1.2 }));
    store.reloadFromStorage();
    expect(store.config()).toMatchObject({ radius: 20, density: 1.2 });
    store.resetConfig();
  });
  it("keeps custom accents readable", () => {
    expect(luminance(adaptAccent("#ffff00", "light"))).toBeLessThan(0.2);
    expect(luminance(adaptAccent("#000033", "dark"))).toBeGreaterThan(0.3);
  });
});

describe("wallpapers", () => {
  it("maps routes and resolves modes", () => {
    expect(pageForRoute("#/")).toBe("home");
    expect(pageForRoute("#/marketplace/item/1")).toBe("market");
    expect(pageForRoute("#/settings?tab=appearance")).toBe("settings");
    expect(pageForRoute("/downloads")).toBe("versions");
    expect(pageForRoute("/constructor")).toBe("home");
    expect(builtinUrl("home")).toBe("./images/dusk/home.jpg");
    expect(resolveWallpaper({ ...DEFAULT_CONFIG, pageWallpapers: { home: "custom:a" } }, "home")).toEqual({ kind: "custom", id: "a", page: "home" });
    expect(resolveWallpaper({ ...DEFAULT_CONFIG, wallpaperMode: "global" }, "market")).toEqual({ kind: "builtin", page: "home" });
    expect(resolveWallpaper({ ...DEFAULT_CONFIG, wallpaperMode: "slideshow" }, "home", 8)).toEqual({ kind: "builtin", page: "instances" });
    expect(nextSlide(2, 3, false)).toBe(0);
    expect(nextSlide(1, 3, true, () => 0)).toBe(2);
  });
  it("enforces media limits and stores files", async () => {
    expect(validateMedia({ type: "image/svg+xml", size: 10 }, [])).toBeTruthy();
    expect(validateMedia({ type: "image/png", size: MEDIA_LIMITS.image + 1 }, [])).toBeTruthy();
    expect(validateMedia({ type: "video/mp4", size: MEDIA_LIMITS.video + 1 }, [])).toBeTruthy();
    const big = { id: "x", name: "x", kind: "video", type: "video/mp4", size: MEDIA_LIMITS.total, addedAt: 0 } as MediaMeta;
    expect(validateMedia({ type: "image/png", size: 10 }, [big])).toBeTruthy();
    const meta = await addMedia(new File(["abc"], "a.png", { type: "image/png" }));
    expect(await mediaUrl(meta.id)).toBe("blob:test");
    store.updateConfig({ globalWallpaper: `custom:${meta.id}`, slideshow: [`custom:${meta.id}`] });
    await removeMedia(meta.id);
    store.forgetMedia(meta.id);
    expect(mediaList()).toEqual([]);
    expect(store.config().globalWallpaper).toBe(DEFAULT_CONFIG.globalWallpaper);
    expect(store.config().slideshow).toEqual([]);
  });
});

describe("store", () => {
  it("persists, manages profiles and resets", () => {
    store.updateConfig({ radius: 4 });
    expect(store.saveProfile("  ")).toBeTruthy();
    expect(store.saveProfile("方角")).toBeNull();
    store.saveProfile("方角");
    expect(store.profiles()).toHaveLength(1);
    const exported = store.exportConfig();
    store.resetConfig();
    expect(store.config()).toEqual(DEFAULT_CONFIG);
    store.loadProfile(store.profiles()[0]!.id);
    store.reloadFromStorage();
    expect(store.config().radius).toBe(4);
    store.deleteProfile(store.profiles()[0]!.id);
    expect(store.importConfig(exported).ok).toBe(true);
    expect(store.profiles()).toHaveLength(1);
  });
});

describe("components", () => {
  it("renders the backdrop with fallback and pauses for games", async () => {
    window.location.hash = "#/multiplayer";
    const { container } = render(() => <Backdrop />);
    const el = container.querySelector<HTMLElement>(".pz-backdrop")!;
    expect(el.style.position).toBe("fixed");
    expect(el.style.pointerEvents).toBe("none");
    const img = el.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("./images/dusk/multiplayer.jpg");
    fireEvent.error(img);
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector(".pz-layer")).not.toBeNull();
    expect(el.querySelector("canvas")).not.toBeNull();
    launchStore.getState().onStarted("i", "s", 1);
    expect(effectsPaused()).toBe(true);
    launchStore.getState().onExit("i", "s", 0);
    expect(effectsPaused()).toBe(false);
    root.dataset.motion = "reduced";
    await tick();
    expect(el.querySelector("canvas")).toBeNull();
    expect(particleCount("snow", 1, true)).toBeGreaterThan(particleCount("snow", 0.2, true));
  });
  it("plays custom video", async () => {
    const meta = await addMedia(new File(["abc"], "a.webm", { type: "video/webm" }));
    store.updateConfig({ wallpaperMode: "global", globalWallpaper: `custom:${meta.id}` });
    const { container } = render(() => <Backdrop />);
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
  });
  it("drives settings from the panel", async () => {
    render(() => <PersonalizePanel />);
    fireEvent.click(screen.getByText("樱吹雪"));
    expect(store.config().preset).toBe("sakura");
    fireEvent.click(screen.getByRole("tab", { name: "玻璃" }));
    fireEvent.click(screen.getByText("水晶"));
    expect(store.config().glass).toBe("crystal");
    fireEvent.input(screen.getByLabelText("圆角"), { target: { value: "10" } });
    expect(store.config().radius).toBe(10);
    fireEvent.click(screen.getByRole("tab", { name: "方案管理" }));
    fireEvent.input(screen.getByLabelText("方案名称"), { target: { value: "测试" } });
    fireEvent.click(screen.getByText("保存当前方案"));
    expect(store.profiles()[0]?.name).toBe("测试");
    fireEvent.click(screen.getByText("恢复默认"));
    fireEvent.click(screen.getByText("确认恢复默认"));
    expect(store.config()).toEqual(DEFAULT_CONFIG);
    for (const name of ["壁纸", "特效", "色彩与字体", "动效与性能"]) fireEvent.click(screen.getByRole("tab", { name }));
    fireEvent.click(screen.getByText("性能优先"));
    expect(store.config().perf).toBe("lite");
  });
});
