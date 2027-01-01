import { describe, expect, it } from "vitest";
import { isPackArchiveName, parsePackSource } from "../src/core/market/pack-source.js";
import { parseCurseForgeLoader } from "../src/instance/ImportManager.js";
import { clientJarMirrorUrls, manifestSources, urlCandidates } from "../src/infrastructure/mirror/mirrors.js";

describe("pack source parser", () => {
  it("recognizes Modrinth and CurseForge project links", () => {
    expect(parsePackSource("https://modrinth.com/modpack/fabulously-optimized")).toEqual({
      kind: "modrinth",
      id: "fabulously-optimized",
    });
    expect(parsePackSource("https://modrinth.com/modpack/foo/version/abc123")).toEqual({
      kind: "modrinth",
      id: "foo",
      versionId: "abc123",
    });
    expect(parsePackSource("https://www.curseforge.com/minecraft/modpacks/all-the-mods-9/files/12345")).toEqual({
      kind: "curseforge",
      id: "all-the-mods-9",
      versionId: "12345",
    });
    expect(parsePackSource("https://cdn.example/pack.mrpack")).toEqual({
      kind: "url",
      url: "https://cdn.example/pack.mrpack",
    });
  });

  it("recognizes ids, slugs and provider prefixes", () => {
    expect(parsePackSource("925200")).toEqual({ kind: "curseforge", id: "925200" });
    expect(parsePackSource("fabulously-optimized")).toEqual({ kind: "modrinth", id: "fabulously-optimized" });
    expect(parsePackSource("curseforge:all-the-mods-9")).toEqual({ kind: "curseforge", id: "all-the-mods-9" });
    expect(parsePackSource("modrinth:sodium")).toEqual({ kind: "modrinth", id: "sodium" });
  });

  it("accepts mrpack and zip archive names", () => {
    expect(isPackArchiveName("Pack.MRPACK")).toBe(true);
    expect(isPackArchiveName("pack.zip")).toBe(true);
    expect(isPackArchiveName("readme.txt")).toBe(false);
  });
});

describe("CurseForge loader ids", () => {
  it("parses loader prefixes including Minecraft-qualified forge ids", () => {
    expect(parseCurseForgeLoader("forge-47.2.0")).toEqual({ loader: "forge", version: "47.2.0" });
    expect(parseCurseForgeLoader("forge-1.20.1-47.2.0")).toEqual({ loader: "forge", version: "47.2.0" });
    expect(parseCurseForgeLoader("fabric-0.15.11")).toEqual({ loader: "fabric", version: "0.15.11" });
    expect(parseCurseForgeLoader("quilt-0.26.0")).toEqual({ loader: "quilt", version: "0.26.0" });
    expect(parseCurseForgeLoader("neoforge-21.1.77")).toEqual({ loader: "neoforge", version: "21.1.77" });
    expect(parseCurseForgeLoader("liteloader-1.0")).toEqual({ loader: "liteloader", version: "1.0" });
  });
});

describe("custom upstream mirrors", () => {
  const custom = { mode: "custom" as const, customBase: "https://mirror.example.com" };

  it("rewrites Mojang hosts against the custom base and keeps official fallback", () => {
    expect(urlCandidates("https://libraries.minecraft.net/com/mojang/foo.jar", custom)).toEqual([
      "https://mirror.example.com/maven/com/mojang/foo.jar",
      "https://libraries.minecraft.net/com/mojang/foo.jar",
    ]);
    expect(manifestSources(custom)[0]).toBe("https://mirror.example.com/mc/game/version_manifest_v2.json");
    expect(clientJarMirrorUrls("1.20.1", custom)).toEqual(["https://mirror.example.com/version/1.20.1/client"]);
    expect(clientJarMirrorUrls("1.20.1", "official")).toEqual([]);
  });
});
