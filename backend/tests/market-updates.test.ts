import { describe, expect, it, vi } from "vitest";
import { ContentManager } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";

function makeManager(versions: Array<Record<string, unknown>>, rows: Array<Record<string, unknown>>) {
  const client = {
    installedContent: { findMany: vi.fn(async () => rows) },
    marketVersion: { findUnique: vi.fn(async () => ({ versionName: "1.0.0" })) },
  };
  const instances = {
    require: vi.fn(async () => ({ id: "inst-1", minecraftVersion: "1.20.1", loader: "fabric" })),
  };
  const market = { versions: vi.fn(async () => versions) };
  const manager = new ContentManager(
    makeConfig(), { client } as never, instances as never, new EventBus(), makeLogger(), {} as never, market as never,
  );
  return { manager, market };
}

describe("ContentManager.checkMarketUpdates", () => {
  it("reports a newer Minecraft- and loader-compatible release", async () => {
    const { manager } = makeManager(
      [
        { id: "v3", versionName: "3.0.0", minecraftVersions: ["1.20.1"], loader: null, loaders: ["fabric"] },
        { id: "v2", versionName: "2.0.0", minecraftVersions: ["1.20.1"], loader: null, loaders: ["forge"] },
        { id: "v1", versionName: "1.0.0", minecraftVersions: ["1.20.1"], loader: null, loaders: ["fabric"] },
      ],
      [{ instanceId: "inst-1", versionId: "v1", fileName: "mod.jar", type: "mod", marketItem: { externalId: "proj-1", provider: "modrinth", name: "Mod", type: "mod" } }],
    );
    const updates = await manager.checkMarketUpdates("inst-1");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ projectId: "proj-1", latestVersionId: "v3", latestVersionName: "3.0.0", currentVersionName: "1.0.0" });
  });

  it("skips projects without a newer compatible release and isolates failures", async () => {
    const { manager } = makeManager(
      [{ id: "v1", versionName: "1.0.0", minecraftVersions: ["1.20.1"], loader: null, loaders: ["fabric"] }],
      [
        { instanceId: "inst-1", versionId: "v1", fileName: "a.jar", type: "mod", marketItem: { externalId: "proj-1", provider: "modrinth", name: "A", type: "mod" } },
        { instanceId: "inst-1", versionId: "v9", fileName: "b.jar", type: "mod", marketItem: { externalId: "proj-2", provider: "modrinth", name: "B", type: "mod" } },
      ],
    );
    const updates = await manager.checkMarketUpdates("inst-1");
    expect(updates).toEqual([]);
  });
});
