import { FEATURES, type FeatureDef } from "./catalog";
import { DOCK_FEATURES, EMBEDDED_FEATURES, OFFICIAL_GROUPS } from "./officialGroups";

export type FeatureSlot =
  | "dock"
  | "top"
  | "home"
  | "instances"
  | "marketplace"
  | "downloads"
  | "multiplayer"
  | "settings"
  | "accounts"
  | "diagnostics"
  | "utilities";

export const SLOT_LABEL: Record<FeatureSlot, string> = {
  dock: "启动栏",
  top: "顶部栏",
  home: "启动工作区",
  instances: "游戏库",
  marketplace: "下载市场",
  downloads: "下载任务",
  multiplayer: "联机",
  settings: "设置",
  accounts: "账户",
  diagnostics: "诊断",
  utilities: "实用工具",
};

const PAGE_SLOT: Record<string, FeatureSlot> = {
  home: "home",
  instances: "instances",
  marketplace: "marketplace",
  downloads: "downloads",
  multiplayer: "multiplayer",
  accounts: "accounts",
  "settings-general": "settings",
  "settings-appearance": "settings",
  "settings-java": "settings",
  "settings-downloads": "settings",
  "settings-about": "settings",
  "settings-logs": "diagnostics",
  "settings-utilities": "utilities",
};

const SLOT_BY_ID = new Map<string, FeatureSlot>();
for (const id of EMBEDDED_FEATURES) {
  if (id === "N053" || id === "N054" || id === "N060") SLOT_BY_ID.set(id, "home");
  else if (id === "N055") SLOT_BY_ID.set(id, "downloads");
  else if (id === "N056") SLOT_BY_ID.set(id, "instances");
  else if (id === "N057") SLOT_BY_ID.set(id, "settings");
  else SLOT_BY_ID.set(id, "top");
}
for (const id of DOCK_FEATURES) SLOT_BY_ID.set(id, "dock");
for (const [page, groups] of Object.entries(OFFICIAL_GROUPS)) {
  const slot = PAGE_SLOT[page] ?? "settings";
  for (const group of groups) {
    for (const id of group.ids) SLOT_BY_ID.set(id, slot);
  }
}

export function slotFor(feature: FeatureDef): FeatureSlot {
  return SLOT_BY_ID.get(feature.id) ?? "settings";
}

export function featuresFor(slot: FeatureSlot): FeatureDef[] {
  return FEATURES.filter((feature) => slotFor(feature) === slot);
}

export function placementCounts(): Record<FeatureSlot, number> {
  const counts = {
    dock: 0, top: 0, home: 0, instances: 0, marketplace: 0, downloads: 0,
    multiplayer: 0, settings: 0, accounts: 0, diagnostics: 0, utilities: 0,
  };
  for (const feature of FEATURES) counts[slotFor(feature)] += 1;
  return counts;
}
