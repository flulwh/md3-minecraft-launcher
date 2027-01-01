import { describe, expect, it, vi } from "vitest";
import { UpdateCheckService, compareVersions, pickWindowsInstaller } from "../src/services/update-check-service.js";

function makeService(env: Record<string, string>, getJson: ReturnType<typeof vi.fn>): UpdateCheckService {
  const config = { env, isProd: false } as never;
  return new UpdateCheckService(config, { warn: vi.fn() } as never, { getJson } as never);
}

describe("update-check-service", () => {
  it("compareVersions orders numeric components correctly", () => {
    expect(compareVersions("1.2.0", "1.2.0")).toBe(0);
    expect(compareVersions("1.2.1", "1.2.0")).toBe(1);
    expect(compareVersions("0.1.0", "0.2.0")).toBe(-1);
    expect(compareVersions("v1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.10.0", "1.9.0")).toBe(1);
  });

  it("reports update available when latest tag is newer", async () => {
    const getJson = vi.fn(async () => ({
      tag_name: "v0.2.0",
      html_url: "https://example.invalid/releases/tag/v0.2.0",
      body: "- fix A\n- fix B",
      prerelease: false,
      published_at: "2026-12-24T00:00:00Z",
      assets: [
        { name: "notes.txt", browser_download_url: "https://example.invalid/notes.txt", size: 12 },
        { name: "flu-0.2.0-setup.exe", browser_download_url: "https://example.invalid/flu-0.2.0-setup.exe", size: 2048 },
      ],
    }));
    const svc = makeService({ LAUNCHER_VERSION: "0.1.0", UPSTREAM_REPO: "x/y" }, getJson);
    const result = await svc.check();
    expect(result.updateAvailable).toBe(true);
    expect(result.latestVersion).toBe("0.2.0");
    expect(result.releaseUrl).toMatch(/releases\/tag\/v0.2.0/);
    expect(result.releaseNotes).toContain("fix A");
    expect(result.downloadUrl).toBe("https://example.invalid/flu-0.2.0-setup.exe");
    expect(result.assetName).toBe("flu-0.2.0-setup.exe");
    expect(result.assetSize).toBe(2048);
  });

  it("picks the Windows setup asset from a release", () => {
    expect(pickWindowsInstaller([
      { name: "flu-portable.zip", browser_download_url: "https://example.invalid/flu.zip" },
      { name: "flu-1.0.0-setup.exe", browser_download_url: "https://example.invalid/flu-setup.exe", size: 10 },
    ])?.name).toBe("flu-1.0.0-setup.exe");
    expect(pickWindowsInstaller([
      { name: "flu-1.0.1-setup.exe", browser_download_url: "https://example.invalid/flu-setup.exe", size: 10 },
      { name: "flu-1.0.1-setup.zip", browser_download_url: "https://example.invalid/flu-setup.zip", size: 20 },
    ])?.name).toBe("flu-1.0.1-setup.zip");
  });

  it("reports no update when current is latest, caching the result", async () => {
    const getJson = vi.fn(async () => ({ tag_name: "v0.1.0" }));
    const svc = makeService({ LAUNCHER_VERSION: "0.1.0", UPSTREAM_REPO: "x/y" }, getJson);
    const first = await svc.check();
    const second = await svc.check();
    expect(first.updateAvailable).toBe(false);
    expect(second).toBe(first);
    expect(getJson).toHaveBeenCalledTimes(1);
  });

  it("reads a JSON update feed when UPDATE_FEED_URL is set", async () => {
    const getJson = vi.fn(async () => ({
      version: "1.2.0",
      notes: "installer refresh",
      downloadUrl: "https://example.invalid/flu-1.2.0-setup.exe",
      assetName: "flu-1.2.0-setup.exe",
      assetSize: 4096,
      publishedAt: "2027-01-01T00:00:00Z",
    }));
    const svc = makeService({ LAUNCHER_VERSION: "1.0.0", UPDATE_FEED_URL: "https://example.invalid/feed.json" }, getJson);
    const result = await svc.check();
    expect(result.updateAvailable).toBe(true);
    expect(result.latestVersion).toBe("1.2.0");
    expect(result.downloadUrl).toBe("https://example.invalid/flu-1.2.0-setup.exe");
    expect(getJson).toHaveBeenCalledWith("https://example.invalid/feed.json");
  });

  it("returns empty result when UPSTREAM_REPO is unset or the API fails", async () => {
    const unset = makeService({ LAUNCHER_VERSION: "0.1.0" }, vi.fn());
    expect((await unset.check()).latestVersion).toBeNull();
    const failing = makeService({ LAUNCHER_VERSION: "0.1.0", UPSTREAM_REPO: "x/y" }, vi.fn(async () => { throw new Error("boom"); }));
    const result = await failing.check();
    expect(result.updateAvailable).toBe(false);
    expect(result.latestVersion).toBeNull();
  });
});
