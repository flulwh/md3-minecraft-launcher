import type { PageId, PersonalizeConfig, WallpaperRef } from "./schema";

const ROUTES: Record<string, PageId> = {
  "": "home", home: "home", tools: "home",
  instances: "instances", instance: "instances", worlds: "instances",
  versions: "versions", downloads: "versions",
  market: "market", marketplace: "market",
  multiplayer: "multiplayer", servers: "multiplayer",
  studio: "studio", beta: "studio",
  settings: "settings", accounts: "settings", help: "settings",
};

export function pageForRoute(path: string): PageId {
  const first = path.replace(/^#/, "").split(/[?#]/)[0]!.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  return Object.prototype.hasOwnProperty.call(ROUTES, first) ? ROUTES[first]! : "home";
}

export const builtinUrl = (page: PageId): string => `./images/dusk/${page}.jpg`;

export const FALLBACKS: Record<PageId, string> = {
  home: "linear-gradient(180deg, #2e2c5e 0%, #7a5f9e 55%, #c98aa8 80%, #3a2f55 100%)",
  instances: "linear-gradient(180deg, #2a2a58 0%, #6f5a98 55%, #d39a9a 78%, #352c50 100%)",
  versions: "linear-gradient(180deg, #2c2f60 0%, #6a629e 55%, #b08cb4 80%, #34305a 100%)",
  market: "linear-gradient(180deg, #2f2858 0%, #7d5a94 55%, #e0a080 78%, #3c2c4c 100%)",
  multiplayer: "linear-gradient(180deg, #262c5c 0%, #5f5c9c 55%, #a88cc0 80%, #2e2e58 100%)",
  studio: "linear-gradient(180deg, #33295e 0%, #86609e 55%, #d49ab8 80%, #3c2e58 100%)",
  settings: "linear-gradient(180deg, #25264a 0%, #5a5284 55%, #9484ac 80%, #2c2a48 100%)",
};

export type ResolvedWallpaper = { kind: "none" } | { kind: "gradient"; page: PageId } | { kind: "builtin"; page: PageId } | { kind: "custom"; id: string; page: PageId };

export function resolveRef(ref: WallpaperRef, page: PageId): ResolvedWallpaper {
  if (ref.startsWith("builtin:")) return { kind: "builtin", page: ref.slice(8) as PageId };
  if (ref.startsWith("custom:")) return { kind: "custom", id: ref.slice(7), page };
  return { kind: "builtin", page };
}

export function resolveWallpaper(c: PersonalizeConfig, page: PageId, slide = 0): ResolvedWallpaper {
  switch (c.wallpaperMode) {
    case "none": return { kind: "none" };
    case "gradient": return { kind: "gradient", page };
    case "global": return resolveRef(c.globalWallpaper, page);
    case "slideshow": {
      const ref = c.slideshow[slide % Math.max(1, c.slideshow.length)];
      return ref ? resolveRef(ref, page) : { kind: "builtin", page };
    }
    default: return resolveRef(c.pageWallpapers[page] ?? "auto", page);
  }
}

export function nextSlide(current: number, count: number, shuffle: boolean, random = Math.random): number {
  if (count <= 1) return 0;
  const cur = current % count;
  return (cur + (shuffle ? 1 + Math.floor(random() * (count - 1)) : 1)) % count;
}

export function backdropFilter(c: PersonalizeConfig): string {
  if (c.perf === "lite") return "none";
  const parts: string[] = [];
  if (c.bgBlur > 0) parts.push(`blur(${c.bgBlur}px)`);
  if (c.brightness !== 1) parts.push(`brightness(${c.brightness})`);
  if (c.saturation !== 1) parts.push(`saturate(${c.saturation})`);
  if (c.hue !== 0) parts.push(`hue-rotate(${c.hue}deg)`);
  return parts.join(" ") || "none";
}

/** In lite mode filters are dropped, so brightness is approximated through the dim layer. */
export function dimAlpha(c: PersonalizeConfig): number {
  if (c.perf !== "lite") return c.dim;
  return Math.min(0.95, Math.max(0, c.dim + (1 - c.brightness) * 0.8));
}
