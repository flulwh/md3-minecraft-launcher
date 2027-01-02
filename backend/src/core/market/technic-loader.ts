import type AdmZip from "adm-zip";
import { ValidationError } from "../../errors/index.js";
import { MAX_ENTRY_BYTES } from "../../utils/zip-safety.js";

export interface TechnicLoader {
  loader: string;
  loaderVersion: string | null;
  /** Directory prefix inside the archive ("" or "wrapper/"). */
  root: string;
}

const MAX_JSON_BYTES = 8 * 1024 * 1024;

interface VersionJson {
  id?: unknown;
  inheritsFrom?: unknown;
  libraries?: Array<{ name?: unknown }>;
  arguments?: { game?: unknown[] };
  minecraftArguments?: unknown;
}

function gameArgs(json: VersionJson): string[] {
  if (typeof json.minecraftArguments === "string") return json.minecraftArguments.split(/\s+/);
  return (json.arguments?.game ?? []).filter((arg): arg is string => typeof arg === "string");
}

function argValue(args: string[], flag: string): string | null {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] ?? null : null;
}

/** Keeps the full maven coordinate when Forge carries a branch suffix (1.7.10-10.13.4.1614-1.7.10). */
function forgeVersion(mc: string, coordinate: string): string {
  if (!coordinate.startsWith(`${mc}-`)) return coordinate;
  const rest = coordinate.slice(mc.length + 1);
  return rest.includes("-") ? coordinate : rest;
}

/** Identifies the mod loader declared by a launcher version profile. */
export function loaderFromVersionJson(json: VersionJson, minecraft: string): { loader: string; loaderVersion: string } | null {
  const mc = typeof json.inheritsFrom === "string" && json.inheritsFrom ? json.inheritsFrom : minecraft;
  const libs = (Array.isArray(json.libraries) ? json.libraries : [])
    .map((lib) => (typeof lib?.name === "string" ? lib.name.split(":") : []))
    .filter((parts) => parts.length >= 3 && parts[2]);
  const find = (group: string, artifact: string): string | null =>
    libs.find(([g, a]) => g === group && a === artifact)?.[2]?.split("@")[0] ?? null;

  const args = gameArgs(json);
  const neo = find("net.neoforged", "neoforge") ?? argValue(args, "--fml.neoForgeVersion");
  if (neo) return { loader: "neoforge", loaderVersion: neo };
  const fabric = find("net.fabricmc", "fabric-loader");
  if (fabric) return { loader: "fabric", loaderVersion: fabric };
  const quilt = find("org.quiltmc", "quilt-loader");
  if (quilt) return { loader: "quilt", loaderVersion: quilt };
  const forge = find("net.minecraftforge", "forge") ?? find("net.minecraftforge", "minecraftforge") ?? argValue(args, "--fml.forgeVersion");
  if (forge) return { loader: "forge", loaderVersion: forgeVersion(mc, forge) };

  const id = typeof json.id === "string" ? json.id : "";
  const byId: Array<[RegExp, string]> = [
    [/^fabric-loader-([^-]+)-/, "fabric"],
    [/^quilt-loader-(.+)-[^-]+$/, "quilt"],
    [/^neoforge-(.+)$/, "neoforge"],
    [/^\d[\w.]*-[Ff]orge-?(.+)$/, "forge"],
  ];
  for (const [pattern, loader] of byId) {
    const match = pattern.exec(id)?.[1];
    if (match) return { loader, loaderVersion: loader === "forge" ? forgeVersion(mc, match) : match };
  }
  return null;
}

function normalize(name: string): string {
  return name.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
}

function readJson(entry: AdmZip.IZipEntry | undefined): VersionJson | null {
  if (!entry || entry.header.size > MAX_JSON_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(entry.getData().toString("utf8").replace(/^\uFEFF/, ""));
    if (!parsed || typeof parsed !== "object") return null;
    // Legacy Forge installers nest the profile under `versionInfo`.
    const nested = (parsed as { versionInfo?: VersionJson }).versionInfo;
    return nested && typeof nested === "object" ? nested : parsed as VersionJson;
  } catch {
    return null;
  }
}

function findRoot(names: string[]): string {
  const marker = /^(?:bin\/(?:version\.json|modpack\.jar)|mods\/)/i;
  if (names.some((n) => marker.test(n))) return "";
  const roots = new Set(names.map((n) => n.split("/")[0]));
  if (roots.size !== 1) return "";
  const root = `${[...roots][0]}/`;
  return names.some((n) => marker.test(n.slice(root.length))) ? root : "";
}

export async function detectTechnicLoader(archivePath: string, minecraft: string): Promise<TechnicLoader> {
  const AdmZipCtor = (await import("adm-zip")).default;
  let zip: AdmZip;
  try { zip = new AdmZipCtor(archivePath); }
  catch { throw new ValidationError("无法读取 Technic 整合包压缩包"); }
  const entries = new Map(zip.getEntries().map((entry) => [normalize(entry.entryName), entry]));
  const names = [...entries.keys()];
  const root = findRoot(names);

  const profiles: VersionJson[] = [];
  const direct = readJson(entries.get(`${root}bin/version.json`));
  if (direct) profiles.push(direct);
  const jar = entries.get(`${root}bin/modpack.jar`);
  if (jar && jar.header.size <= MAX_ENTRY_BYTES) {
    try {
      const inner = new AdmZipCtor(jar.getData());
      for (const name of ["version.json", "install_profile.json"]) {
        const profile = readJson(inner.getEntry(name) ?? undefined);
        if (profile) profiles.push(profile);
      }
    } catch { /* unreadable jar: fall through to the checks below */ }
  }
  for (const profile of profiles) {
    const found = loaderFromVersionJson(profile, minecraft);
    if (found) return { ...found, root };
  }
  const hasMods = names.some((n) => n.startsWith(root) && /^(core)?mods\/.+\.(jar|zip|litemod)$/i.test(n.slice(root.length)));
  if (jar || direct || hasMods) {
    throw new ValidationError("无法识别这个 Technic 整合包使用的模组加载器（bin/version.json 或 bin/modpack.jar 缺失或不受支持），已中止导入");
  }
  return { loader: "vanilla", loaderVersion: null, root };
}
