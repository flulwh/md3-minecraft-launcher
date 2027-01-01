import { describe, expect, it, vi } from "vitest";
import { ContentManager } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";

function harness() {
  const versions = [
    { id: "v3", versionName: "3.0.0", minecraftVersions: ["1.20.1"], loader: null, loaders: ["fabric"] },
    { id: "v1", versionName: "1.0.0", minecraftVersions: ["1.20.1"], loader: null, loaders: ["fabric"] },
  ];
  const rows = [
    { instanceId: "inst-1", versionId: "v1", fileName: "a.jar", type: "mod", marketItem: { externalId: "proj-1", provider: "modrinth", name: "A", type: "mod" } },
  ];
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
  return { manager };
}

describe("ContentManager.applyMarketUpdates", () => {
  it("updates every project that has a compatible newer release", async () => {
    const { manager } = harness();
    const install = vi.spyOn(manager, "installMarket").mockResolvedValue({
      type: "mod", kind: "mod", fileName: "a.jar", replaced: null,
    } as never);
    const result = await manager.applyMarketUpdates("inst-1");
    expect(result.updated).toEqual(["proj-1"]);
    expect(result.failed).toEqual([]);
    expect(install).toHaveBeenCalledWith("inst-1", "modrinth", "proj-1", "v3");
  });

  it("updates only the requested projects", async () => {
    const { manager } = harness();
    const install = vi.spyOn(manager, "installMarket").mockResolvedValue({
      type: "mod", kind: "mod", fileName: "a.jar", replaced: null,
    } as never);
    const skipped = await manager.applyMarketUpdates("inst-1", ["other-project"]);
    expect(skipped.updated).toEqual([]);
    expect(install).not.toHaveBeenCalled();
    const result = await manager.applyMarketUpdates("inst-1", ["proj-1"]);
    expect(result.updated).toEqual(["proj-1"]);
    expect(install).toHaveBeenCalledWith("inst-1", "modrinth", "proj-1", "v3");
  });

  it("collects per-project failures and continues with the remaining updates", async () => {
    const { manager } = harness();
    vi.spyOn(manager, "installMarket").mockRejectedValueOnce(new Error("network down"));
    const result = await manager.applyMarketUpdates("inst-1");
    expect(result.updated).toEqual([]);
    expect(result.failed).toEqual([{ projectId: "proj-1", name: "A", error: "network down" }]);
  });
});
