import { describe, expect, it } from "vitest";
import { parsePackSource } from "../src/core/market/pack-source.js";
import { parseCurseForgeLoader } from "../src/instance/ImportManager.js";
import { LiteLoaderAdapter } from "../src/core/loaders/liteloader-adapter.js";
import { JavaProvisioner, MANAGED_JAVA_MAJORS } from "../src/core/java/java-provisioner.js";
import { DEFAULT_MICROSOFT_CLIENT_ID } from "../src/core/authentication/microsoft-auth-service.js";
import { makeConfig, makeLogger } from "./helpers.js";

describe("legacy pack sources", () => {
  it("recognizes Technic and FTB links without treating bare numbers as FTB", () => {
    expect(parsePackSource("https://www.technicpack.net/modpack/tekkit.552560")).toEqual({
      kind: "technic",
      slug: "tekkit",
    });
    expect(parsePackSource("technic:tekkit")).toEqual({ kind: "technic", slug: "tekkit" });
    expect(parsePackSource("ftb:126")).toEqual({ kind: "ftb", id: "126" });
    expect(parsePackSource("ftb:126/12599")).toEqual({ kind: "ftb", id: "126", versionId: "12599" });
    expect(parsePackSource("https://www.feed-the-beast.com/modpacks/126-ftb-presents-direwolf20")).toEqual({
      kind: "ftb",
      id: "126",
    });
    expect(parsePackSource("126")).toEqual({ kind: "curseforge", id: "126" });
  });
});

describe("LiteLoader ids", () => {
  it("builds a filesystem-safe inheriting profile id", () => {
    const adapter = new LiteLoaderAdapter({} as never, {} as never, makeLogger());
    expect(adapter.versionId("1.12.2", "1.12.2-SNAPSHOT")).toBe("1.12.2-LiteLoader1.12.2-1.12.2-SNAPSHOT");
    expect(parseCurseForgeLoader("liteloader-1.12.2")).toEqual({ loader: "liteloader", version: "1.12.2" });
  });
});

describe("managed Java catalog", () => {
  it("lists the Temurin majors the launcher can download", () => {
    const provisioner = new JavaProvisioner(makeConfig(), {} as never, makeLogger());
    expect(provisioner.catalog().map((item) => item.major)).toEqual([...MANAGED_JAVA_MAJORS]);
  });
});

describe("Microsoft login defaults", () => {
  it("ships a public client id that settings can override", () => {
    expect(DEFAULT_MICROSOFT_CLIENT_ID).toMatch(/^[0-9a-f-]{36}$/);
  });
});
