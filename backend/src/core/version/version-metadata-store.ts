import fs from "node:fs";
import path from "node:path";
import { HttpClient } from "../../infrastructure/http/http-client.js";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { VersionNotFoundError } from "../../errors/index.js";
import { assertInside } from "../../utils/paths.js";
import { ManifestVersion, VersionManifestService } from "./version-manifest.js";
import { versionJsonSchema } from "./schema.js";
import { VersionJson } from "./types.js";
import { urlCandidates } from "../../infrastructure/mirror/mirrors.js";

/**
 * Loads raw version JSONs from:
 *   1. local custom versions dir (user/loader installed profiles)
 *   2. disk cache keyed by manifest sha1
 *   3. Mojang meta servers
 */
export class VersionMetadataStore {
  constructor(
    private readonly config: AppConfig,
    private readonly http: HttpClient,
    private readonly manifests: VersionManifestService,
    private readonly logger?: Logger,
  ) {}

  async getRaw(id: string): Promise<{ json: VersionJson; source: "local" | "cache" | "remote" }> {
    // 1. local override (custom ids that may not exist in the manifest)
    const localFile = this.localVersionFile(id);
    if (localFile && fs.existsSync(localFile)) {
      return { json: this.readAndValidate(localFile, id), source: "local" };
    }

    // 2. Forge/NeoForge version ids (e.g. "26.2-forge-65.1.3") are not in
    //    Mojang's manifest. If not installed locally, the caller must install
    //    the loader first — falling back to the base vanilla JSON would break
    //    the inheritsFrom chain.
    if (this.isLoaderId(id)) {
      throw new VersionNotFoundError(id);
    }

    const entry = await this.manifests.findVersion(id);
    if (!entry) {
      throw new VersionNotFoundError(id);
    }

    // 3. local file matching manifest id (may have been downloaded before)
    if (localFile && fs.existsSync(localFile)) {
      return { json: this.readAndValidate(localFile, id), source: "local" };
    }

    // 4. remote with disk cache handled by http-level caching of the raw text is
    //    not applicable here (binary integrity via sha1); use explicit file cache.
    const cacheFile = path.join(this.config.cacheDir, `version-${entry.sha1}.json`);
    if (fs.existsSync(cacheFile)) {
      try {
        return { json: this.readAndValidate(cacheFile, id), source: "cache" };
      } catch {
        fs.rmSync(cacheFile, { force: true });
      }
    }

    const json = await this.fetchRemote(entry);
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(json));
    delete this.cacheIndex;
    return { json, source: "remote" };
  }

  /** Persists a raw version JSON into the shared versions store (loader installs use this). */
  saveLocal(id: string, json: unknown): void {
    const dir = path.join(this.config.versionsDir, id);
    assertInside(this.config.versionsDir, dir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${id}.json`),
      JSON.stringify(json, null, 2),
    );
  }

  /**
   * Reads version metadata that is already on disk, without touching the
   * network. Vanilla metadata is only kept in the sha1-keyed cache, so that
   * cache is indexed by the id stored inside each file.
   */
  readOffline(id: string): VersionJson | null {
    const localFile = this.localVersionFile(id);
    if (localFile && fs.existsSync(localFile)) return this.readAndValidate(localFile, id);
    if (this.isLoaderId(id)) return null;
    return this.cachedVersions().get(id) ?? null;
  }

  private cacheIndex?: { stamp: number; byId: Map<string, VersionJson> };

  private cachedVersions(): Map<string, VersionJson> {
    let stamp: number;
    try {
      stamp = fs.statSync(this.config.cacheDir).mtimeMs;
    } catch {
      return new Map();
    }
    if (this.cacheIndex?.stamp === stamp) return this.cacheIndex.byId;
    const byId = new Map<string, VersionJson>();
    const seen = new Map<string, number>();
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.config.cacheDir);
    } catch {
      return byId;
    }
    for (const name of names) {
      if (!/^version-.+\.json$/.test(name)) continue;
      const file = path.join(this.config.cacheDir, name);
      try {
        const mtime = fs.statSync(file).mtimeMs;
        const json = this.readAndValidate(file, "");
        if ((seen.get(json.id) ?? -1) > mtime) continue;
        seen.set(json.id, mtime);
        byId.set(json.id, json);
      } catch {
        /* unreadable cache entries are ignored; getRaw() cleans them up */
      }
    }
    this.cacheIndex = { stamp, byId };
    return byId;
  }

  hasLocal(id: string): boolean {
    const file = this.localVersionFile(id);
    return file !== null && fs.existsSync(file);
  }

  localVersionPath(id: string): string | null {
    const safeId = id.replace(/[^a-zA-Z0-9._-]/g, "_");
    if (safeId !== id) return null;
    return path.join(this.config.versionsDir, id, `${id}.json`);
  }

  /** Whether the version id was produced by a mod-loader adapter (contains a loader infix). */
  private isLoaderId(id: string): boolean {
    return /-forge-|-neoforge-|^forge-|^neoforge-|LiteLoader/i.test(id);
  }

  private localVersionFile(id: string): string | null {
    const p = this.localVersionPath(id);
    if (!p) return null;
    try {
      assertInside(this.config.versionsDir, p);
      return p;
    } catch {
      return null;
    }
  }

  private readAndValidate(file: string, expectedId: string): VersionJson {
    const raw: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    const parsed = versionJsonSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid version JSON at ${file}: ${parsed.error.issues[0]?.message ?? "unknown"}`);
    }
    if (parsed.data.id !== expectedId && !parsed.data.inheritsFrom) {
      this.logger?.debug({ file, expectedId, actualId: parsed.data.id }, "version id mismatch");
    }
    return parsed.data as VersionJson;
  }

  private async fetchRemote(entry: ManifestVersion): Promise<VersionJson> {
    const mirror = await this.manifests.currentMirrorConfig();
    const candidates = urlCandidates(entry.url, mirror);
    let lastError: unknown;
    for (const candidate of candidates) {
      try {
        const res = await this.http.getJson<unknown>(candidate);
        const parsed = versionJsonSchema.safeParse(res);
        if (!parsed.success) {
          throw new Error(
            `Invalid version JSON for ${entry.id}: ${parsed.error.issues.map((i) => i.message).join(", ")}`,
          );
        }
        return parsed.data as VersionJson;
      } catch (err) {
        lastError = err;
        this.logger?.debug({ url: candidate, err }, "version json mirror candidate failed");
      }
    }
    throw lastError instanceof Error ? lastError : new Error(`No reachable source for version JSON ${entry.id}`);
  }
}
