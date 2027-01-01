import { Badge, type BadgeTone } from "../fabrickit";
import { AppIcon } from "./AppIcon";

const LOADER_STYLE: Record<string, { icon: string; tone: BadgeTone; title: string }> = {
  vanilla: { icon: "grass", tone: "neutral", title: "原版" },
  fabric: { icon: "bolt", tone: "accent", title: "Fabric" },
  forge: { icon: "local_fire_department", tone: "warning", title: "Forge" },
  neoforge: { icon: "whatshot", tone: "warning", title: "NeoForge" },
  quilt: { icon: "grid_view", tone: "accent", title: "Quilt" },
  liteloader: { icon: "layers", tone: "neutral", title: "LiteLoader" },
};

/** Quiet loader badge with a mark, shared by cards and detail headers. */
export function LoaderChip({ loader, version }: { loader: string; version?: string | null }) {
  const style = LOADER_STYLE[loader] ?? { icon: "extension", tone: "neutral" as BadgeTone, title: loader };
  return (
    <Badge size="sm" tone={style.tone} title={style.title}>
      <AppIcon name={style.icon} size={12} filled />
      {style.title}
      {version ? ` ${version}` : ""}
    </Badge>
  );
}
