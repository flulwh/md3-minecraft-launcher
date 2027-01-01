import { describe, expect, it } from "vitest";
import { updateForFile, updatesForKind } from "../src/lib/contentUpdates";
import type { MarketUpdateEntry } from "../src/api/marketApi";

const updates: MarketUpdateEntry[] = [
  {
    projectId: "sodium",
    provider: "modrinth",
    name: "Sodium",
    type: "mod",
    fileName: "sodium.jar",
    versionId: "old",
    currentVersionName: "0.5.0",
    latestVersionId: "new",
    latestVersionName: "0.6.0",
  },
  {
    projectId: "faithful",
    provider: "modrinth",
    name: "Faithful",
    type: "resourcepack",
    fileName: "faithful.zip",
    versionId: "old-pack",
    currentVersionName: "1.0",
    latestVersionId: "new-pack",
    latestVersionName: "1.1",
  },
];

describe("content updates", () => {
  it("keeps only updates that belong to the open content tab", () => {
    expect(updatesForKind(updates, "mod").map((item) => item.projectId)).toEqual(["sodium"]);
    expect(updatesForKind(updates).map((item) => item.projectId)).toEqual(["sodium", "faithful"]);
  });

  it("matches a disabled mod file to its market update", () => {
    expect(updateForFile(updates, "sodium.jar.disabled")?.latestVersionName).toBe("0.6.0");
  });
});
