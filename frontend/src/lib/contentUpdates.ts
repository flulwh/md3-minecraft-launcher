import type { ContentKind } from "../api/types";
import type { MarketUpdateEntry } from "../api/marketApi";

const KIND_BY_TYPE: Record<string, ContentKind> = {
  mod: "mod",
  resourcepack: "resourcepack",
  shader: "shaderpack",
};

export function contentKindOfUpdate(type: string): ContentKind | null {
  return KIND_BY_TYPE[type] ?? null;
}

export function updatesForKind(updates: readonly MarketUpdateEntry[], kind?: ContentKind): MarketUpdateEntry[] {
  if (!kind) return updates.filter((update) => contentKindOfUpdate(update.type) !== null);
  return updates.filter((update) => contentKindOfUpdate(update.type) === kind);
}

export function updateForFile(updates: readonly MarketUpdateEntry[], fileName: string): MarketUpdateEntry | undefined {
  const active = fileName.replace(/\.disabled$/i, "");
  return updates.find((update) => update.fileName === fileName || update.fileName === active);
}

export function updateKindLabel(type: string): string {
  if (type === "mod") return "模组";
  if (type === "resourcepack") return "资源包";
  if (type === "shader") return "光影";
  return "内容";
}
