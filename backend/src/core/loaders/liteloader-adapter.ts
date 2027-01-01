import fs from "node:fs";
import path from "node:path";
import { Logger } from "../../config/logger.js";
import { HttpClient } from "../../infrastructure/http/http-client.js";
import { AppError } from "../../errors/index.js";
import { VersionMetadataStore } from "../version/version-metadata-store.js";
import type { LoaderVersion, ModLoaderAdapter } from "./mod-loader-adapter.js";

interface LiteLoaderBuild {
  version?: string;
  tweakClass?: string;
  md5?: string;
  libraries?: Array<{ name?: string; url?: string }>;
}

interface LiteLoaderVersionsJson {
  versions?: Record<string, {
    artefacts?: { "com.mumfrey:liteloader"?: Record<string, LiteLoaderBuild> };
    snapshots?: { "com.mumfrey:liteloader"?: Record<string, LiteLoaderBuild> };
  }>;
}

const META_URLS = [
  "https://bmclapi2.bangbang93.com/maven/com/mumfrey/liteloader/versions.json",
  "https://dl.liteloader.com/versions/versions.json",
];

const MAVEN_BASE = "https://bmclapi2.bangbang93.com/maven/";

export class LiteLoaderAdapter implements ModLoaderAdapter {
  readonly id = "liteloader" as const;
  readonly displayName = "LiteLoader";

  constructor(
    private readonly http: HttpClient,
    private readonly store: VersionMetadataStore,
    private readonly logger: Logger,
  ) {}

  versionId(minecraftVersion: string, loaderVersion: string): string {
    return `${minecraftVersion}-LiteLoader${minecraftVersion}-${loaderVersion}`;
  }

  versionIdCandidates(minecraftVersion: string, loaderVersion: string): string[] {
    return [this.versionId(minecraftVersion, loaderVersion)];
  }

  async getVersions(minecraftVersion: string): Promise<LoaderVersion[]> {
    const builds = await this.buildsFor(minecraftVersion);
    return builds.map((build) => ({
      id: build.version!,
      stable: !build.version!.toUpperCase().includes("SNAPSHOT"),
    }));
  }

  async install(minecraftVersion: string, loaderVersion: string): Promise<string> {
    const builds = await this.buildsFor(minecraftVersion);
    const build = builds.find((entry) => entry.version === loaderVersion);
    if (!build?.version) {
      throw new AppError("LOADER_INSTALL_FAILED", `找不到 LiteLoader ${loaderVersion}（Minecraft ${minecraftVersion}）`);
    }
    const id = this.versionId(minecraftVersion, loaderVersion);
    const jarPath = loaderVersion.toUpperCase().includes("SNAPSHOT")
      ? `com/mumfrey/liteloader/${loaderVersion}/liteloader-${loaderVersion}.jar`
      : `com/mumfrey/liteloader/${minecraftVersion}/liteloader-${loaderVersion}.jar`;
    const libraries = [
      ...(build.libraries ?? []).flatMap((lib) => lib.name ? [{ name: lib.name, ...(lib.url ? { url: lib.url } : {}) }] : []),
      {
        name: `com.mumfrey:liteloader:${loaderVersion}`,
        downloads: {
          artifact: {
            path: jarPath,
            url: `${MAVEN_BASE}${jarPath}`,
          },
        },
      },
    ];
    this.store.saveLocal(id, {
      id,
      inheritsFrom: minecraftVersion,
      type: "release",
      mainClass: "net.minecraft.launchwrapper.Launch",
      minecraftArguments: `--username ${"${auth_player_name}"} --version ${"${version_name}"} --gameDir ${"${game_directory}"} --assetsDir ${"${assets_root}"} --assetIndex ${"${assets_index_name}"} --uuid ${"${auth_uuid}"} --accessToken ${"${auth_access_token}"} --userProperties ${"${user_properties}"} --userType ${"${user_type}"} --tweakClass ${build.tweakClass || "com.mumfrey.liteloader.launch.LiteLoaderTweaker"}`,
      libraries,
    });
    this.logger.info({ versionId: id }, "liteloader profile installed");
    return id;
  }

  async uninstall(versionId: string): Promise<void> {
    const file = this.store.localVersionPath(versionId);
    if (!file) throw new AppError("LOADER_INSTALL_FAILED", `Invalid version id '${versionId}'`);
    if (fs.existsSync(file)) fs.rmSync(file);
    const dir = path.dirname(file);
    try {
      if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    } catch {
      /* directory may already be gone */
    }
  }

  async validate(versionId: string): Promise<boolean> {
    const file = this.store.localVersionPath(versionId);
    return file !== null && fs.existsSync(file);
  }

  private async buildsFor(minecraftVersion: string): Promise<LiteLoaderBuild[]> {
    try {
      const meta = await this.loadMeta();
      const entry = meta.versions?.[minecraftVersion];
      if (entry) {
        const collected: LiteLoaderBuild[] = [];
        for (const group of [entry.artefacts?.["com.mumfrey:liteloader"], entry.snapshots?.["com.mumfrey:liteloader"]]) {
          if (!group) continue;
          for (const [key, build] of Object.entries(group)) {
            if (key === "latest" || !build.version) continue;
            if (!collected.some((item) => item.version === build.version)) collected.push(build);
          }
        }
        if (collected.length > 0) return collected;
      }
    } catch (err) {
      this.logger.debug({ err, minecraftVersion }, "liteloader versions.json unavailable");
    }
    return this.buildsFromList(minecraftVersion);
  }

  private async buildsFromList(minecraftVersion: string): Promise<LiteLoaderBuild[]> {
    const url = `https://bmclapi2.bangbang93.com/liteloader/list?mcversion=${encodeURIComponent(minecraftVersion)}`;
    const data = await this.http.getJson<{
      builds?: Array<LiteLoaderBuild & { mcversion?: string }>;
      "com.mumfrey:liteloader"?: Record<string, LiteLoaderBuild>;
    }>(url);
    const fromBuilds = (data.builds ?? []).flatMap((build) => build.version ? [build] : []);
    if (fromBuilds.length > 0) return fromBuilds;
    const group = data["com.mumfrey:liteloader"];
    if (!group) return [];
    return Object.values(group).filter((build) => Boolean(build.version));
  }

  private async loadMeta(): Promise<LiteLoaderVersionsJson> {
    let lastError: unknown;
    for (const url of META_URLS) {
      try {
        return await this.http.getJson<LiteLoaderVersionsJson>(url);
      } catch (err) {
        lastError = err;
        this.logger.debug({ url, err }, "liteloader metadata candidate failed");
      }
    }
    throw lastError instanceof Error ? lastError : new AppError("LOADER_INSTALL_FAILED", "无法读取 LiteLoader 版本列表");
  }
}
