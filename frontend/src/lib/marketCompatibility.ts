import type { MarketContentType, MarketVersion } from "../api/types";

export function supportsInstance(
  version: MarketVersion,
  type: MarketContentType,
  instance: { minecraftVersion: string; loader: string },
): boolean {
  if (!version.minecraftVersions.includes(instance.minecraftVersion)) return false;
  const loaders = version.loaders ?? (version.loader ? [version.loader] : []);
  return (type !== "mod" && type !== "modpack") || loaders.includes(instance.loader);
}
