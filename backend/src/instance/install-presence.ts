import fs from "node:fs";
import type { AppConfig } from "../config/env.js";
import type { LoaderRegistry } from "../core/loaders/loader-registry.js";
import { isBinaryPatchLoader, missingLoaderArtifacts, requiredLoaderArtifacts } from "../core/loaders/loader-artifacts.js";
import { LibraryResolver } from "../core/libraries/library-resolver.js";
import type { ResolvedVersion } from "../core/version/types.js";
import type { VersionService } from "../services/version-service.js";
import type { DownloadService } from "../services/download-service.js";
import { currentRuntime } from "../utils/runtime-env.js";

export interface InstallTarget {
  minecraftVersion: string;
  loader: string;
  loaderVersion: string | null;
  status?: string;
  installedAt?: Date | string | null;
}

export interface InstallPresence {
  versionId: string;
  installed: boolean;
  /** Metadata read from disk; null when it is unavailable offline. */
  resolved: ResolvedVersion | null;
  resolveError?: string;
}

export interface PresenceDeps {
  loaders: Pick<LoaderRegistry, "get">;
  versions: Pick<VersionService, "hasLocal" | "resolve"> & Partial<Pick<VersionService, "resolveOffline">>;
  downloads: Pick<DownloadService, "clientJarPath">;
}

export function hasInstallRecord(target: InstallTarget): boolean {
  if (target.status !== undefined) return target.status === "READY";
  return target.installedAt !== null && target.installedAt !== undefined;
}

function usesLoaderProfile(target: InstallTarget): boolean {
  return target.loader !== "vanilla" && Boolean(target.loaderVersion);
}

export function instanceVersionId(deps: PresenceDeps, target: InstallTarget): string {
  if (!usesLoaderProfile(target)) return target.minecraftVersion;
  const fallback = `${target.loader}-${target.loaderVersion}-${target.minecraftVersion}`;
  const adapter = deps.loaders.get(target.loader);
  if (!adapter) return fallback;
  const candidates = adapter.versionIdCandidates(target.minecraftVersion, target.loaderVersion!);
  return candidates.find((id) => deps.versions.hasLocal(id)) ?? candidates[0] ?? fallback;
}

function present(file: string): boolean {
  try {
    const st = fs.statSync(file);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

/**
 * Single source of truth for whether an instance's game is on disk.
 *
 * Loader profiles live under versions/<id>/<id>.json. Vanilla metadata does
 * not: the installer keeps it in the cache and only writes the client jar, so
 * a vanilla install is recognised by its install record plus that jar.
 */
export async function inspectInstall(deps: PresenceDeps, target: InstallTarget): Promise<InstallPresence> {
  const versionId = instanceVersionId(deps, target);
  const local = deps.versions.hasLocal(versionId);
  const vanilla = !usesLoaderProfile(target);
  if ((!local && !(vanilla && hasInstallRecord(target)))) return { versionId, installed: false, resolved: null };

  let resolved: ResolvedVersion | null = null;
  let resolveError: string | undefined;
  try {
    resolved = deps.versions.resolveOffline
      ? await deps.versions.resolveOffline(versionId)
      : await deps.versions.resolve(versionId);
  } catch (err) {
    resolveError = err instanceof Error ? err.message : String(err);
  }

  let installed = true;
  if (!local && resolveError === undefined) {
    const jar = deps.downloads.clientJarPath(resolved ?? ({ id: versionId, jarId: versionId } as ResolvedVersion));
    installed = present(jar);
  }
  return { versionId, installed, resolved, ...(resolveError !== undefined ? { resolveError } : {}) };
}

export type StaleInstall = { status: "CREATED" | "BROKEN"; lastError: string | null } | null;

/** Read-only check of a persisted READY row against the files on disk. */
export function createReadinessProbe(config: AppConfig, deps: PresenceDeps) {
  const libraries = new LibraryResolver(config);
  return async (target: InstallTarget): Promise<StaleInstall> => {
    const presence = await inspectInstall(deps, target);
    if (!presence.installed) return { status: "CREATED", lastError: null };
    const resolved = presence.resolved;
    if (!resolved) return null;

    const { classpath, natives } = libraries.resolve(resolved.libraries, currentRuntime());
    const missing = new Set<string>();
    const jar = deps.downloads.clientJarPath(resolved);
    if (!present(jar)) missing.add(jar);
    for (const lib of [...classpath, ...natives]) {
      if (!lib.artifact.producedLocally && !present(lib.artifact.file)) missing.add(lib.artifact.file);
    }
    for (const file of missingGeneratedArtifacts(config, target, presence.versionId, resolved, classpath)) missing.add(file);
    return missing.size > 0
      ? { status: "BROKEN", lastError: `缺少 ${missing.size} 个游戏文件，可修复或重新安装。` }
      : null;
  };
}

export function missingGeneratedArtifacts(
  config: AppConfig,
  target: InstallTarget,
  versionId: string,
  resolved: ResolvedVersion,
  classpath: Parameters<typeof requiredLoaderArtifacts>[0]["libraries"],
): string[] {
  if (!isBinaryPatchLoader(target.loader)) return [];
  return missingLoaderArtifacts(requiredLoaderArtifacts({
    versionsDir: config.versionsDir,
    librariesDir: config.librariesDir,
    versionId,
    libraries: classpath,
    gameArgs: resolved.arguments?.game,
  }));
}
