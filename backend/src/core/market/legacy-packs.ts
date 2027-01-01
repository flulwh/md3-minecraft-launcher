import { ValidationError } from "../../errors/index.js";
import { assertPublicHttpsUrl } from "../../utils/public-url.js";

export interface TechnicPackInfo {
  slug: string;
  name: string;
  minecraft: string;
  version: string;
  downloadUrl: string | null;
  solder: string | null;
}

export interface SolderBuild {
  minecraft: string;
  forge: string | null;
  mods: Array<{ name: string; url: string; md5?: string; filesize?: number }>;
}

export interface FtbPackInfo {
  id: string;
  name: string;
  versions: Array<{ id: string; name: string; minecraft: string; loader: string; loaderVersion: string | null }>;
}

export interface FtbVersionInfo {
  id: string;
  name: string;
  minecraft: string;
  loader: string;
  loaderVersion: string | null;
  files: Array<{ path: string; url: string; sha1?: string; size?: number }>;
}

async function getJson<T>(url: string): Promise<T> {
  await assertPublicHttpsUrl(url);
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "flu-launcher" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new ValidationError(`请求失败（HTTP ${response.status}）`);
  return response.json() as Promise<T>;
}

export async function fetchTechnicPack(slug: string): Promise<TechnicPackInfo> {
  const data = await getJson<{
    name?: string;
    displayName?: string;
    minecraft?: string;
    version?: string;
    url?: string | null;
    solder?: string | null;
    error?: string;
  }>(`https://api.technicpack.net/modpack/${encodeURIComponent(slug)}?build=latest`);
  if (data.error || !data.name) throw new ValidationError(data.error || "找不到这个 Technic 整合包");
  return {
    slug: data.name,
    name: data.displayName || data.name,
    minecraft: data.minecraft || "",
    version: data.version || "",
    downloadUrl: data.url || null,
    solder: data.solder || null,
  };
}

export async function fetchSolderBuild(solderBase: string, slug: string, build?: string): Promise<SolderBuild> {
  const base = solderBase.endsWith("/") ? solderBase : `${solderBase}/`;
  const index = await getJson<{ recommended?: string; latest?: string }>(`${base}modpack/${encodeURIComponent(slug)}`);
  const chosen = build || index.recommended || index.latest;
  if (!chosen) throw new ValidationError("Technic 整合包没有可安装的构建");
  const data = await getJson<{
    minecraft?: string;
    forge?: string | null;
    mods?: Array<{ name?: string; url?: string; md5?: string; filesize?: number }>;
    error?: string;
  }>(`${base}modpack/${encodeURIComponent(slug)}/${encodeURIComponent(chosen)}`);
  if (data.error || !data.minecraft) throw new ValidationError(data.error || "无法读取 Technic 构建");
  return {
    minecraft: data.minecraft,
    forge: data.forge || null,
    mods: (data.mods ?? []).flatMap((mod) => mod.url && mod.name ? [{
      name: mod.name,
      url: mod.url,
      ...(mod.md5 ? { md5: mod.md5 } : {}),
      ...(mod.filesize !== undefined ? { filesize: mod.filesize } : {}),
    }] : []),
  };
}

function loaderFromTargets(targets: Array<{ type?: string; name?: string; version?: string }>): { minecraft: string; loader: string; loaderVersion: string | null } {
  const game = targets.find((target) => target.type === "game" || target.name === "minecraft");
  const loader = targets.find((target) => target.type === "modloader");
  const loaderName = (loader?.name || "vanilla").toLowerCase();
  const normalized = loaderName === "neoforge" || loaderName === "forge" || loaderName === "fabric" || loaderName === "quilt" || loaderName === "liteloader"
    ? loaderName
    : "vanilla";
  return {
    minecraft: game?.version || "",
    loader: normalized,
    loaderVersion: loader?.version || null,
  };
}

export async function fetchFtbPack(id: string): Promise<FtbPackInfo> {
  const data = await getJson<{
    id?: number;
    name?: string;
    status?: string;
    versions?: Array<{ id?: number; name?: string; targets?: Array<{ type?: string; name?: string; version?: string }> }>;
  }>(`https://api.modpacks.ch/public/modpack/${encodeURIComponent(id)}`);
  if (data.status !== "success" || !data.id || !data.name) throw new ValidationError("找不到这个 FTB 整合包");
  return {
    id: String(data.id),
    name: data.name,
    versions: (data.versions ?? []).flatMap((version) => {
      if (!version.id) return [];
      const resolved = loaderFromTargets(version.targets ?? []);
      return [{ id: String(version.id), name: version.name || String(version.id), ...resolved }];
    }),
  };
}

export async function fetchFtbVersion(packId: string, versionId: string): Promise<FtbVersionInfo> {
  const data = await getJson<{
    id?: number;
    name?: string;
    status?: string;
    targets?: Array<{ type?: string; name?: string; version?: string }>;
    files?: Array<{ path?: string; name?: string; url?: string; sha1?: string; size?: number; serveronly?: boolean; optional?: boolean }>;
  }>(`https://api.modpacks.ch/public/modpack/${encodeURIComponent(packId)}/${encodeURIComponent(versionId)}`);
  if (data.status !== "success" || !data.id) throw new ValidationError("无法读取 FTB 整合包版本");
  const resolved = loaderFromTargets(data.targets ?? []);
  if (!resolved.minecraft) throw new ValidationError("FTB 整合包缺少 Minecraft 版本");
  return {
    id: String(data.id),
    name: data.name || String(data.id),
    ...resolved,
    files: (data.files ?? []).flatMap((file) => {
      if (!file.url || !file.name || file.serveronly || file.optional) return [];
      const folder = (file.path || ".").replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
      const rel = folder && folder !== "." ? `${folder}/${file.name}` : file.name;
      if (rel.includes("..")) return [];
      return [{
        path: rel,
        url: file.url,
        ...(file.sha1 ? { sha1: file.sha1 } : {}),
        ...(file.size !== undefined ? { size: file.size } : {}),
      }];
    }),
  };
}

export function ftbSlugFromUrl(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean);
  const index = parts.findIndex((part) => part === "modpacks" || part === "modpack");
  const slug = index >= 0 ? parts[index + 1] : parts[0];
  return slug && /^\d+$/.test(slug) ? slug : null;
}
