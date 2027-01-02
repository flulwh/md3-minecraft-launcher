import fs from "node:fs";
import path from "node:path";
import { mavenArtifactPath, parseMavenName } from "../libraries/maven.js";
import type { ArgumentEntry, ResolvedLibrary } from "../version/types.js";
import { assertInside } from "../../utils/paths.js";

/** Sidecar written by the installer adapter, listing generated client files. */
export const LOADER_ARTIFACTS_FILE = "loader-artifacts.json";

export function isBinaryPatchLoader(loader: string): boolean {
  return loader === "forge" || loader === "neoforge";
}

/** The patched client produced by an install profile's processors, if any. */
export function patchedClientCoord(installProfile: unknown): string | null {
  if (!installProfile || typeof installProfile !== "object") return null;
  const data = (installProfile as { data?: Record<string, { client?: unknown }> }).data;
  const value = data?.["PATCHED"]?.client;
  if (typeof value !== "string") return null;
  const match = /^\[(.+)\]$/.exec(value.trim());
  return match?.[1] && parseMavenName(match[1]) ? match[1] : null;
}

export function writeLoaderArtifacts(versionDir: string, coords: string[]): void {
  fs.writeFileSync(path.join(versionDir, LOADER_ARTIFACTS_FILE), JSON.stringify({ artifacts: coords }, null, 2));
}

function readRecordedArtifacts(versionDir: string): string[] | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(versionDir, LOADER_ARTIFACTS_FILE), "utf8")) as { artifacts?: unknown };
    if (Array.isArray(raw.artifacts)) return raw.artifacts.filter((a): a is string => typeof a === "string");
  } catch {
    /* installed by an older launcher */
  }
  try {
    const profile: unknown = JSON.parse(fs.readFileSync(path.join(versionDir, "install_profile.json"), "utf8"));
    const coord = patchedClientCoord(profile);
    return coord ? [coord] : null;
  } catch {
    return null;
  }
}

/** Forge 1.17-1.20.x and NeoForge 1.20.2-1.21.x keep the patched client off the classpath. */
function inferPatchedClient(gameArgs: ArgumentEntry[]): string[] {
  const arg = (flag: string): string | undefined => {
    const i = gameArgs.indexOf(flag);
    const value = i >= 0 ? gameArgs[i + 1] : undefined;
    return typeof value === "string" ? value : undefined;
  };
  const mc = arg("--fml.mcVersion");
  if (!mc?.startsWith("1.")) return [];
  const forge = arg("--fml.forgeVersion");
  if (forge && arg("--fml.forgeGroup") === "net.minecraftforge" && arg("--fml.mcpVersion")) {
    return [`net.minecraftforge:forge:${mc}-${forge}:client`];
  }
  const neo = arg("--fml.neoForgeVersion");
  if (neo && /^\d{8}\.\d{6}$/.test(arg("--fml.neoFormVersion") ?? "")) {
    return [`net.neoforged:neoforge:${neo}:client`];
  }
  return [];
}

/**
 * Files a Forge/NeoForge installer must have generated. Official installers
 * do not embed a marker entry, so presence of these files is the contract.
 */
export function requiredLoaderArtifacts(input: {
  versionsDir: string;
  librariesDir: string;
  versionId: string;
  libraries: ResolvedLibrary[];
  gameArgs: ArgumentEntry[] | undefined;
}): string[] {
  const files = new Set(
    input.libraries.filter((lib) => lib.artifact.producedLocally === true).map((lib) => lib.artifact.file),
  );
  const versionDir = path.join(input.versionsDir, input.versionId.replace(/[^a-zA-Z0-9._-]/g, "_"));
  const coords = readRecordedArtifacts(versionDir) ?? inferPatchedClient(input.gameArgs ?? []);
  for (const coord of coords) {
    const parsed = parseMavenName(coord);
    if (!parsed) continue;
    const file = path.join(input.librariesDir, mavenArtifactPath(parsed));
    assertInside(input.librariesDir, file);
    files.add(file);
  }
  return [...files];
}

export function missingLoaderArtifacts(files: string[]): string[] {
  return files.filter((file) => {
    try {
      const st = fs.statSync(file);
      return !st.isFile() || st.size === 0;
    } catch {
      return true;
    }
  });
}
