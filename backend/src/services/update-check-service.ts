/**
 * Launcher self-update check.
 *
 * Queries the GitHub releases API for the configured repository and compares
 * the latest non-prerelease tag with the running launcher version (semver-ish
 * numeric comparison). Results are cached for 10 minutes so the settings page
 * can poll freely without hammering the API.
 */
import { HttpClient } from "../infrastructure/http/http-client.js";
import type { AppConfig } from "../config/env.js";
import type { Logger } from "../config/logger.js";

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number | null;
  checkedAt: string;
}

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
  content_type?: string;
}

interface GithubRelease {
  tag_name?: string;
  html_url?: string;
  body?: string;
  prerelease?: boolean;
  draft?: boolean;
  published_at?: string;
  assets?: GithubReleaseAsset[];
}

interface UpdateFeed {
  version?: string;
  notes?: string;
  downloadUrl?: string;
  publishedAt?: string;
  assetName?: string;
  assetSize?: number;
  releaseUrl?: string;
}

export function pickWindowsInstaller(assets: GithubReleaseAsset[] | undefined): GithubReleaseAsset | null {
  if (!assets?.length) return null;
  const named = (suffix: string) => assets.filter((asset) => {
    const name = asset.name?.toLowerCase() ?? "";
    return name.endsWith(suffix) && Boolean(asset.browser_download_url);
  });
  const exes = named(".exe");
  const setupExe = exes.find((asset) => /setup|install/i.test(asset.name ?? ""));
  if (setupExe) return setupExe;
  if (exes[0]) return exes[0];
  const zips = named(".zip");
  return zips.find((asset) => /setup|install/i.test(asset.name ?? "")) ?? null;
}

const CACHE_TTL_MS = 10 * 60_000;

export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(/[.-]/).map((p) => /^\d+$/.test(p) ? Number(p) : p);
  const pb = b.replace(/^v/i, "").split(/[.-]/).map((p) => /^\d+$/.test(p) ? Number(p) : p);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined && y === undefined) return 0;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return x < y ? -1 : 1;
    } else if (typeof x === "string" && typeof y === "string") {
      if (x !== y) return x < y ? -1 : 1;
    } else {
      // numbers sort before strings
      return typeof x === "number" ? -1 : 1;
    }
  }
  return 0;
}

export class UpdateCheckService {
  private readonly http: HttpClient;
  private cache: { at: number; result: UpdateCheckResult } | null = null;
  private inFlight: Promise<UpdateCheckResult> | null = null;

  constructor(
    private readonly config: AppConfig,
    private readonly logger: Logger,
    http?: HttpClient,
  ) {
    this.http = http ?? new HttpClient(config);
  }

  async check(force = false): Promise<UpdateCheckResult> {
    const now = Date.now();
    if (!force && this.cache && now - this.cache.at < CACHE_TTL_MS) return this.cache.result;
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.doCheck().finally(() => {
      this.inFlight = null;
    });
    const result = await this.inFlight;
    this.cache = { at: now, result };
    return result;
  }

  private async doCheck(): Promise<UpdateCheckResult> {
    const currentVersion = this.config.env.LAUNCHER_VERSION ?? "0.0.0";
    const repo = this.config.env.UPSTREAM_REPO;
    const empty: UpdateCheckResult = {
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: null,
      releaseNotes: null,
      publishedAt: null,
      downloadUrl: null,
      assetName: null,
      assetSize: null,
      checkedAt: new Date().toISOString(),
    };
    const feedUrl = this.config.env.UPDATE_FEED_URL?.trim();
    if (!repo && !feedUrl) return empty;
    try {
      if (feedUrl) {
        const feed = await this.http.getJson<UpdateFeed>(feedUrl);
        const latestVersion = feed.version?.replace(/^v/i, "") ?? null;
        if (!latestVersion) return empty;
        return {
          currentVersion,
          latestVersion,
          updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
          releaseUrl: feed.releaseUrl ?? feedUrl,
          releaseNotes: feed.notes?.slice(0, 2000) ?? null,
          publishedAt: feed.publishedAt ?? null,
          downloadUrl: feed.downloadUrl ?? null,
          assetName: feed.assetName ?? null,
          assetSize: typeof feed.assetSize === "number" ? feed.assetSize : null,
          checkedAt: new Date().toISOString(),
        };
      }
      const release = await this.http.getJson<GithubRelease>(
        `https://api.github.com/repos/${repo}/releases/latest`,
        { headers: { accept: "application/vnd.github+json" } },
      );
      const latestVersion = release.tag_name?.replace(/^v/i, "") ?? null;
      if (!latestVersion) return empty;
      const installer = pickWindowsInstaller(release.assets);
      return {
        currentVersion,
        latestVersion,
        updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
        releaseUrl: release.html_url ?? null,
        releaseNotes: release.body?.slice(0, 2000) ?? null,
        publishedAt: release.published_at ?? null,
        downloadUrl: installer?.browser_download_url ?? null,
        assetName: installer?.name ?? null,
        assetSize: typeof installer?.size === "number" ? installer.size : null,
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      this.logger.warn({ err }, "update check failed");
      return { ...empty, checkedAt: new Date().toISOString() };
    }
  }
}
