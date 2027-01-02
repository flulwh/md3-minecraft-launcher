import { create, persist } from "../lib/zustandShim";
import type { MarketItemSummary } from "../api/types";

export type AccentId = "sage" | "blue" | "amber" | "rose" | "violet" | "azure";
export const DEFAULT_ACCENT: AccentId = "azure";
export type Density = "comfortable" | "compact";
export type Contrast = "normal" | "high";
export type GarbageCollector = "g1" | "zgc" | "shenandoah" | "parallel" | "serial";

export interface Collection {
  id: string;
  name: string;
  description: string;
  color: AccentId;
  instanceIds: string[];
  createdAt: string;
}

export interface JvmPreset {
  id: string;
  name: string;
  description: string;
  minMb: number;
  maxMb: number;
  garbageCollector: GarbageCollector;
  extraArgs: string[];
  builtIn?: boolean;
}

export const ACCENTS: Array<{ id: AccentId; label: string; swatch: string; hint: string }> = [
  { id: "azure", label: "天青", swatch: "#0060c8", hint: "默认的系统蓝" },
  { id: "sage", label: "苔绿", swatch: "#4d7945", hint: "沉静的森林绿" },
  { id: "blue", label: "群青", swatch: "#426b8c", hint: "冷静的蓝灰" },
  { id: "amber", label: "琥珀", swatch: "#96652c", hint: "温暖的铜金" },
  { id: "rose", label: "玫瑰", swatch: "#965064", hint: "柔和的红粉" },
  { id: DEFAULT_ACCENT, label: "紫藤", swatch: "#6f5c9e", hint: "柔和的暮色紫" },
];

export const COLLECTION_COLORS = ACCENTS.filter((accent) => accent.id !== "azure");

export const GARBAGE_COLLECTORS: Array<{ id: GarbageCollector; label: string; args: string[]; hint: string }> = [
  { id: "g1", label: "G1", args: ["-XX:+UseG1GC", "-XX:+ParallelRefProcEnabled", "-XX:MaxGCPauseMillis=200"], hint: "通用首选，低延迟与吞吐平衡" },
  { id: "zgc", label: "ZGC", args: ["-XX:+UseZGC", "-XX:+ZGenerational"], hint: "超大堆与超低停顿，Java 21+" },
  { id: "shenandoah", label: "Shenandoah", args: ["-XX:+UseShenandoahGC"], hint: "低停顿，适合 Linux 与部分发行版" },
  { id: "parallel", label: "Parallel", args: ["-XX:+UseParallelGC"], hint: "高吞吐，适合服务端与低配机器" },
  { id: "serial", label: "Serial", args: ["-XX:+UseSerialGC"], hint: "极小内存占用，仅推荐 1–2 GB 堆" },
];

const BUILTIN_PRESETS: JvmPreset[] = [
  {
    id: "builtin-balanced",
    name: "平衡 · G1",
    description: "大多数整合包的稳妥起点，4 GB 堆与 G1 回收器。",
    minMb: 1024,
    maxMb: 4096,
    garbageCollector: "g1",
    extraArgs: ["-XX:+ParallelRefProcEnabled", "-XX:MaxGCPauseMillis=200"],
    builtIn: true,
  },
  {
    id: "builtin-heavy",
    name: "大型整合包 · 8G",
    description: "300+ Mod 的整合包，给 G1 更大的堆与更长的停顿上限。",
    minMb: 2048,
    maxMb: 8192,
    garbageCollector: "g1",
    extraArgs: ["-XX:+ParallelRefProcEnabled", "-XX:MaxGCPauseMillis=300", "-XX:G1NewSizePercent=20"],
    builtIn: true,
  },
  {
    id: "builtin-lowmem",
    name: "低配 · 2G",
    description: "轻量原版或小型整合包，减少内存压力。",
    minMb: 512,
    maxMb: 2048,
    garbageCollector: "g1",
    extraArgs: ["-XX:+UseCompressedOops"],
    builtIn: true,
  },
  {
    id: "builtin-zgc",
    name: "低停顿 · ZGC",
    description: "Java 21+ 的大堆实例，追求更短 GC 停顿。",
    minMb: 2048,
    maxMb: 8192,
    garbageCollector: "zgc",
    extraArgs: ["-XX:+ZGenerational"],
    builtIn: true,
  },
];

interface WorkspaceState {
  collections: Collection[];
  notes: Record<string, string>;
  recentInstances: string[];
  marketFavorites: MarketItemSummary[];
  recentSearches: string[];
  presets: JvmPreset[];
  density: Density;
  accent: AccentId;
  contrast: Contrast;
  showHints: boolean;
  paletteRecent: string[];

  addCollection: (input: { name: string; description?: string; color?: AccentId }) => string;
  updateCollection: (id: string, patch: Partial<Omit<Collection, "id" | "createdAt">>) => void;
  deleteCollection: (id: string) => void;
  toggleCollectionInstance: (id: string, instanceId: string) => void;
  addInstancesToCollection: (id: string, instanceIds: string[]) => void;
  markInstanceViewed: (id: string) => void;
  setNote: (id: string, note: string) => void;
  toggleMarketFavorite: (item: MarketItemSummary) => void;
  clearMarketFavorites: () => void;
  isMarketFavorite: (id: string, provider?: string) => boolean;
  addRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
  savePreset: (input: Omit<JvmPreset, "id" | "builtIn">) => string;
  removePreset: (id: string) => void;
  setDensity: (density: Density) => void;
  setAccent: (accent: AccentId) => void;
  setContrast: (contrast: Contrast) => void;
  setShowHints: (showHints: boolean) => void;
  rememberPaletteCommand: (id: string) => void;
  exportWorkspace: () => string;
  importWorkspace: (raw: string) => boolean;
  resetWorkspace: () => void;
}

function uid(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

function uniq<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export const workspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      collections: [],
      notes: {},
      recentInstances: [],
      marketFavorites: [],
      recentSearches: [],
      presets: BUILTIN_PRESETS,
      density: "comfortable",
      accent: DEFAULT_ACCENT,
      contrast: "normal",
      showHints: true,
      paletteRecent: [],

      addCollection: (input) => {
        const id = uid("col");
        set((state) => ({
          collections: [
            ...state.collections,
            {
              id,
              name: input.name.trim() || "未命名集合",
              description: input.description?.trim() ?? "",
              color: input.color ?? "sage",
              instanceIds: [],
              createdAt: new Date().toISOString(),
            },
          ],
        }));
        return id;
      },
      updateCollection: (id, patch) =>
        set((state) => ({
          collections: state.collections.map((collection) =>
            collection.id === id ? { ...collection, ...patch } : collection,
          ),
        })),
      deleteCollection: (id) =>
        set((state) => ({ collections: state.collections.filter((collection) => collection.id !== id) })),
      toggleCollectionInstance: (id, instanceId) =>
        set((state) => ({
          collections: state.collections.map((collection) => {
            if (collection.id !== id) return collection;
            const has = collection.instanceIds.includes(instanceId);
            return {
              ...collection,
              instanceIds: has
                ? collection.instanceIds.filter((value) => value !== instanceId)
                : [...collection.instanceIds, instanceId],
            };
          }),
        })),
      addInstancesToCollection: (id, instanceIds) =>
        set((state) => ({
          collections: state.collections.map((collection) =>
            collection.id === id
              ? { ...collection, instanceIds: uniq([...collection.instanceIds, ...instanceIds]) }
              : collection,
          ),
        })),
      markInstanceViewed: (id) =>
        set((state) => ({
          recentInstances: [id, ...state.recentInstances.filter((value) => value !== id)].slice(0, 12),
        })),
      setNote: (id, note) =>
        set((state) => {
          const notes = { ...state.notes };
          if (note.trim()) notes[id] = note;
          else delete notes[id];
          return { notes };
        }),
      toggleMarketFavorite: (item) =>
        set((state) => {
          const exists = state.marketFavorites.some((favorite) => favorite.id === item.id && favorite.provider === item.provider);
          return {
            marketFavorites: exists
              ? state.marketFavorites.filter((favorite) => !(favorite.id === item.id && favorite.provider === item.provider))
              : [item, ...state.marketFavorites],
          };
        }),
      clearMarketFavorites: () => set({ marketFavorites: [] }),
      isMarketFavorite: (id, provider) => get().marketFavorites.some((item) => item.id === id && (provider === undefined || item.provider === provider)),
      addRecentSearch: (query) =>
        set((state) => {
          const value = query.trim();
          if (!value) return state;
          return { recentSearches: [value, ...state.recentSearches.filter((item) => item !== value)].slice(0, 8) };
        }),
      clearRecentSearches: () => set({ recentSearches: [] }),
      savePreset: (input) => {
        const id = uid("preset");
        set((state) => ({ presets: [...state.presets, { ...input, id }] }));
        return id;
      },
      removePreset: (id) =>
        set((state) => ({
          presets: state.presets.filter((preset) => preset.id !== id || preset.builtIn),
        })),
      setDensity: (density) => set({ density }),
      setAccent: (accent) => set({ accent }),
      setContrast: (contrast) => set({ contrast }),
      setShowHints: (showHints) => set({ showHints }),
      rememberPaletteCommand: (id) =>
        set((state) => ({
          paletteRecent: [id, ...state.paletteRecent.filter((value) => value !== id)].slice(0, 8),
        })),
      exportWorkspace: () => {
        const state = workspaceStore.getState();
        return JSON.stringify(
          {
            version: 1,
            exportedAt: new Date().toISOString(),
            collections: state.collections,
            notes: state.notes,
            marketFavorites: state.marketFavorites,
            presets: state.presets.filter((preset) => !preset.builtIn),
            density: state.density,
            accent: state.accent,
            contrast: state.contrast,
            showHints: state.showHints,
          },
          null,
          2,
        );
      },
      importWorkspace: (raw) => {
        try {
          const parsed = JSON.parse(raw) as Partial<WorkspaceState> & { version?: number };
          if (!parsed || typeof parsed !== "object") return false;
          const collections = Array.isArray(parsed.collections)
            ? parsed.collections
                .filter((item): item is Collection => Boolean(item && typeof item.id === "string" && typeof item.name === "string"))
                .map((item) => ({
                  ...item,
                  description: item.description ?? "",
                  color: item.color ?? "sage",
                  instanceIds: Array.isArray(item.instanceIds) ? item.instanceIds.filter((id) => typeof id === "string") : [],
                  createdAt: item.createdAt ?? new Date().toISOString(),
                }))
            : [];
          const importedCustom = Array.isArray(parsed.presets)
            ? parsed.presets.filter(
                (preset): preset is JvmPreset =>
                  Boolean(preset && typeof preset.id === "string" && typeof preset.name === "string" && !preset.builtIn),
              )
            : [];
          set({
            collections,
            notes: parsed.notes && typeof parsed.notes === "object" ? parsed.notes : {},
            marketFavorites: Array.isArray(parsed.marketFavorites) ? parsed.marketFavorites : [],
            presets: [...BUILTIN_PRESETS, ...importedCustom],
            density: parsed.density === "compact" ? "compact" : "comfortable",
            accent: ACCENTS.some((accent) => accent.id === parsed.accent) ? (parsed.accent as AccentId) : "violet",
            contrast: parsed.contrast === "high" ? "high" : "normal",
            showHints: parsed.showHints !== false,
            recentInstances: [],
            recentSearches: [],
            paletteRecent: [],
          });
          return true;
        } catch {
          return false;
        }
      },
      resetWorkspace: () =>
        set({
          collections: [],
          notes: {},
          recentInstances: [],
          marketFavorites: [],
          recentSearches: [],
          presets: BUILTIN_PRESETS,
          density: "comfortable",
          accent: DEFAULT_ACCENT,
          contrast: "normal",
          showHints: true,
          paletteRecent: [],
        }),
    }),
    {
      name: "flu-workspace-v1",
      partialize: (state) => ({
        collections: state.collections,
        notes: state.notes,
        recentInstances: state.recentInstances,
        marketFavorites: state.marketFavorites,
        recentSearches: state.recentSearches,
        presets: state.presets,
        density: state.density,
        accent: state.accent,
        contrast: state.contrast,
        showHints: state.showHints,
        paletteRecent: state.paletteRecent,
      }),
    },
  ),
);

export function presetArgs(preset: JvmPreset): string[] {
  const gc = GARBAGE_COLLECTORS.find((item) => item.id === preset.garbageCollector);
  return [...(gc?.args ?? []), ...preset.extraArgs];
}

export function defaultPresets(): JvmPreset[] {
  return BUILTIN_PRESETS;
}
