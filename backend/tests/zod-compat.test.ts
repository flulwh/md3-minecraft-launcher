import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import {
  createInstanceSchema,
  listVersionsQuerySchema,
  patchInstanceSchema,
  updateSettingsSchema,
} from "../src/api/schemas/index.js";
import { parseBody } from "../src/api/routes/health.js";
import { versionJsonSchema } from "../src/core/version/schema.js";
import type { Database } from "../src/infrastructure/database/database.js";
import { instanceCreateSchema, instancePatchSchema } from "../src/services/instance-service.js";
import { SettingsService, settingsSchema } from "../src/services/settings-service.js";

describe("zod schema compatibility", () => {
  describe.each([
    ["api", createInstanceSchema, patchInstanceSchema],
    ["service", instanceCreateSchema, instancePatchSchema],
  ] as const)("%s instance schemas", (_name, create, patch) => {
    it("still defaults the loader on create", () => {
      expect(create.parse({ name: "x", minecraftVersion: "1.20.1" }).loader).toBe("vanilla");
    });

    it("does not inject defaults into a patch", () => {
      expect(patch.parse({})).toStrictEqual({});
      expect(patch.parse({ name: "renamed" })).toStrictEqual({ name: "renamed" });
      expect(patch.parse({ loader: "fabric" })).toStrictEqual({ loader: "fabric" });
      expect(patch.safeParse({ loader: "unknown" }).success).toBe(false);
    });

    it("keeps arbitrary game argument keys", () => {
      const gameArgs = { "--demo": "", custom: "1" };
      expect(patch.parse({ gameArgs }).gameArgs).toEqual(gameArgs);
      expect(patch.safeParse({ gameArgs: { a: 1 } }).success).toBe(false);
    });
  });

  it("applies query defaults and coercion", () => {
    expect(listVersionsQuerySchema.parse({})).toEqual({ type: "all", limit: 100, offset: 0 });
    expect(listVersionsQuerySchema.parse({ limit: "5" }).limit).toBe(5);
  });

  it("keeps the validation error shape", () => {
    expect(() => createInstanceSchema.parse({})).toThrow(ZodError);
    let details: unknown;
    try {
      parseBody(createInstanceSchema, { name: "x" });
    } catch (err) {
      details = (err as { details?: unknown }).details;
    }
    expect(details).toEqual({ issues: [expect.stringMatching(/^minecraftVersion: .+/)] });
  });

  it("parses Minecraft version JSON with record fields and empty URLs", () => {
    const artifact = { path: "a/b.jar", sha1: "abc", size: 10, url: "https://libraries.minecraft.net/a/b.jar" };
    const json = {
      id: "1.20.1",
      type: "release",
      mainClass: "net.minecraft.client.main.Main",
      arguments: {
        game: ["--username", { rules: [{ action: "allow", features: { is_demo_user: true } }], value: "--demo" }],
        jvm: [{ rules: [{ action: "allow", os: { name: "osx" } }], value: ["-XstartOnFirstThread"] }],
      },
      downloads: { client: artifact, server: artifact },
      libraries: [
        { name: "a:b:1", downloads: { artifact, classifiers: { "natives-windows": artifact } }, natives: { windows: "natives-windows" } },
        { name: "forge:client:1", downloads: { artifact: { ...artifact, url: "" } } },
        { name: "liteloader:c:1", downloads: { artifact: { url: artifact.url } } },
      ],
      assetIndex: { id: "5", sha1: "abc", size: 1, totalSize: 2, url: "https://piston-meta.mojang.com/5.json" },
      javaVersion: { component: "java-runtime-gamma", majorVersion: 17 },
    };
    expect(versionJsonSchema.parse({ ...json, unknownField: 1 })).toEqual(json);
    expect(versionJsonSchema.safeParse({ id: "x", downloads: { client: { ...artifact, url: "nope" } } }).success).toBe(false);
  });

  it("reads saved settings and round-trips them through the update schema", async () => {
    const saved = {
      downloadConcurrency: 8,
      defaultMemoryMaxMb: 4096,
      memoryAuto: false,
      preferredJavaPath: null,
      extraJvmArgs: ["-XX:+UseG1GC"],
      mirrorMode: "bmclapi",
      customMirrorBase: null,
      microsoftClientId: null,
      downloadSpeedLimitKBps: 0,
      httpProxy: null,
    };
    const rows = Object.entries(saved).map(([key, value]) => ({ key, value: JSON.stringify(value) }));
    const db = { client: { setting: { findMany: async () => rows } } } as unknown as Database;
    const loaded = await new SettingsService(db).getAll();
    expect(loaded).toEqual(saved);
    expect(settingsSchema.parse(loaded)).toEqual(saved);
    expect(updateSettingsSchema.parse(loaded)).toEqual(saved);
    expect(updateSettingsSchema.parse({ memoryAuto: true })).toStrictEqual({ memoryAuto: true });
  });
});
