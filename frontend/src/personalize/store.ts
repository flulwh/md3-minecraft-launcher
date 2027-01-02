import { createSignal } from "solid-js";
import { newId } from "./media";
import { applyPreset, type Preset } from "./presets";
import {
  DEFAULT_CONFIG, GLASS_DEFAULTS, SCALE_REVISION, migrateScale, ACCENT_REVISION, migrateAccent, MAX_PROFILES, cleanName, cloneConfig, parseImport, sanitizeConfig, sanitizeProfiles,
  serializeExport, type GlassMode, type ImportResult, type PageId, type PersonalizeConfig, type Profile,
} from "./schema";

export const CONFIG_KEY = "flu.personalize.v1";
export const PROFILES_KEY = "flu.personalize.profiles.v1";

function read(key: string): unknown {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : undefined; } catch { return undefined; }
}
const readConfig = (): PersonalizeConfig => sanitizeConfig(migrateAccent(migrateScale(read(CONFIG_KEY)))).config;
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep working in memory */ }
}

const [config, setConfig] = createSignal<PersonalizeConfig>(readConfig());
const [profiles, setProfiles] = createSignal<Profile[]>(sanitizeProfiles(read(PROFILES_KEY) ?? []).profiles);
export { config, profiles };

export function reloadFromStorage(): void {
  setConfig(readConfig());
  setProfiles(sanitizeProfiles(read(PROFILES_KEY) ?? []).profiles);
}

function commit(next: PersonalizeConfig): void {
  setConfig(next);
  write(CONFIG_KEY, { ...next, scaleRevision: SCALE_REVISION, accentRevision: ACCENT_REVISION });
}
function commitProfiles(next: Profile[]): void {
  setProfiles(next);
  write(PROFILES_KEY, next);
}

export function updateConfig(patch: Partial<PersonalizeConfig>): void {
  commit(sanitizeConfig({ ...config(), preset: "custom", ...patch }).config);
}
export function setGlassMode(glass: GlassMode): void { updateConfig({ glass, ...GLASS_DEFAULTS[glass] }); }
export function usePreset(preset: Preset): void { commit(applyPreset(config(), preset)); }
export function resetConfig(): void { commit(cloneConfig(DEFAULT_CONFIG)); }

export function saveProfile(rawName: string): string | null {
  const name = cleanName(rawName);
  if (!name) return "请输入方案名称";
  const existing = profiles().find((p) => p.name === name);
  if (!existing && profiles().length >= MAX_PROFILES) return `最多保存 ${MAX_PROFILES} 个方案`;
  const profile = { id: existing?.id ?? newId(), name, config: cloneConfig(config()) };
  commitProfiles(existing ? profiles().map((p) => (p.id === existing.id ? profile : p)) : [...profiles(), profile]);
  return null;
}
export function loadProfile(id: string): void {
  const profile = profiles().find((p) => p.id === id);
  if (profile) commit(cloneConfig(profile.config));
}
export function deleteProfile(id: string): void { commitProfiles(profiles().filter((p) => p.id !== id)); }

export const exportConfig = (): string => serializeExport(config(), profiles());
export function importConfig(text: string): ImportResult {
  const result = parseImport(text);
  if (!result.ok) return result;
  commit(result.config);
  const incoming = new Set(result.profiles.map((p) => p.id));
  commitProfiles([...result.profiles, ...profiles().filter((p) => !incoming.has(p.id))].slice(0, MAX_PROFILES));
  return result;
}

function withoutMedia(c: PersonalizeConfig, ref: string): PersonalizeConfig {
  const pageWallpapers: PersonalizeConfig["pageWallpapers"] = {};
  for (const [page, value] of Object.entries(c.pageWallpapers)) if (value !== ref) pageWallpapers[page as PageId] = value;
  return {
    ...c, pageWallpapers,
    globalWallpaper: c.globalWallpaper === ref ? DEFAULT_CONFIG.globalWallpaper : c.globalWallpaper,
    slideshow: c.slideshow.filter((s) => s !== ref),
  };
}
export function forgetMedia(id: string): void {
  const ref = `custom:${id}`;
  commit(withoutMedia(config(), ref));
  commitProfiles(profiles().map((p) => ({ ...p, config: withoutMedia(p.config, ref) })));
}
