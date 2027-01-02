import type { LoaderVersion } from "./mod-loader-adapter.js";

/**
 * NeoForge version prefix for a Minecraft release:
 * 1.21.1 -> "21.1.", 1.21 -> "21.0.", 26.1 -> "26.1.0.", 26.1.2 -> "26.1.2.".
 */
export function neoForgePrefix(minecraftVersion: string): string | null {
  const legacy = /^1\.(\d+)(?:\.(\d+))?$/.exec(minecraftVersion);
  if (legacy) return `${legacy[1]}.${legacy[2] ?? "0"}.`;
  const yearly = /^(\d{2,})\.(\d+)(?:\.(\d+))?$/.exec(minecraftVersion);
  if (yearly) return `${yearly[1]}.${yearly[2]}.${yearly[3] ?? "0"}.`;
  return null;
}

function matches(version: string, minecraftVersion: string): boolean {
  const prefix = neoForgePrefix(minecraftVersion);
  if (prefix) return version.startsWith(prefix) && !version.includes("+");
  const snapshot = /^(\d{2,}\.\d+(?:\.\d+)?)-(snapshot-\d+)$/.exec(minecraftVersion);
  if (snapshot) {
    const base = neoForgePrefix(snapshot[1]!);
    return base !== null && version.startsWith(base) && version.endsWith(`+${snapshot[2]}`);
  }
  // April Fools snapshots, e.g. 0.25w14craftmine.3-beta.
  return version.startsWith(`0.${minecraftVersion}.`);
}

export function isStableNeoForge(version: string): boolean {
  return !/alpha|beta|snapshot/i.test(version);
}

/** Newest first; a release sorts ahead of its own prereleases. */
export function compareNeoForgeDesc(a: string, b: string): number {
  const [coreA = "", preA] = a.split(/-(.*)/s);
  const [coreB = "", preB] = b.split(/-(.*)/s);
  const opts = { numeric: true };
  const core = coreB.localeCompare(coreA, "en", opts);
  if (core !== 0) return core;
  if (preA === undefined || preB === undefined) return preA === preB ? 0 : preA === undefined ? -1 : 1;
  return preB.localeCompare(preA, "en", opts);
}

export function selectNeoForgeVersions(all: string[], minecraftVersion: string): LoaderVersion[] {
  const legacy = minecraftVersion === "1.20.1";
  return [...new Set(all.map((v) => (legacy ? v.replace(/^1\.20\.1-/, "") : v)))]
    .filter((v) => (legacy ? /^47\.\d+\.\d+/.test(v) : matches(v, minecraftVersion)))
    .sort(compareNeoForgeDesc)
    .map((id) => ({ id, stable: isStableNeoForge(id) }));
}

export function parseMavenMetadataVersions(xml: string): string[] {
  return [...xml.matchAll(/<version>\s*([^<\s]+)\s*<\/version>/g)].map((m) => m[1]!);
}
