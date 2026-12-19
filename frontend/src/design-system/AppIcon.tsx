import { styled } from "@mui/material/styles";
import { memo } from "react";
import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, Box, Boxes, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleHelp, ClipboardCheck, Clock, Compass, Copy, Download, EllipsisVertical, ExternalLink, FileArchive, FileCode2, FolderOpen, Gamepad2, Grid2X2, Hammer, HardDrive, HeartPulse, Home, Info, LayoutDashboard, List, LoaderCircle, LogIn, Menu, Minus, Package, PanelLeftClose, Pause, Play, Plus, Power, Puzzle, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, Square, Star, Terminal, Trash2, Upload, UserRound, UserRoundPlus, UsersRound, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/** Gradual icon migration: unmatched legacy glyphs continue to render correctly. */
const icons: Record<string, LucideIcon> = {
  space_dashboard: LayoutDashboard, view_in_ar: Boxes, explore: Compass, downloading: ArrowDownToLine,
  account_circle: UserRound, tune: SlidersHorizontal, add: Plus, search: Search,
  deployed_code: Box, sports_esports: Gamepad2, download: Download, person: UserRound,
  person_add: UserRoundPlus, group: UsersRound, settings: Settings2, home: Home,
  chevron_right: ChevronRight, chevron_left: ChevronLeft, expand_more: ChevronDown,
  arrow_forward: ArrowRight, arrow_back: ArrowLeft, close: X, remove: Minus,
  play_arrow: Play, pause: Pause, stop: Square, more_vert: EllipsisVertical,
  star: Star, delete: Trash2, folder_open: FolderOpen, content_copy: Copy,
  upload_file: Upload, archive: Archive, backup: FileArchive, build: Hammer,
  extension: Puzzle, info: Info, help: CircleHelp, error: CircleAlert,
  check: Check, check_circle: CheckCircle2, sync: RefreshCw, refresh: RefreshCw,
  grid_view: Grid2X2, view_list: List, fact_check: ClipboardCheck,
  terminal: Terminal, code: FileCode2, schedule: Clock, hard_drive: HardDrive,
  health_and_safety: ShieldCheck, healing: HeartPulse, package_2: Package,
  open_in_new: ExternalLink, login: LogIn, power_settings_new: Power,
  left_panel_close: PanelLeftClose, menu: Menu, progress_activity: LoaderCircle,
};

export interface AppIconProps {
  name: string;
  size?: number;
  filled?: boolean;
  weight?: number;
  className?: string;
}

const Glyph = styled("span", {
  shouldForwardProp: (prop) => !["iconSize", "iconFilled", "iconWeight"].includes(String(prop)),
})<{ iconSize: number; iconFilled: boolean; iconWeight: number }>(({ iconSize, iconFilled, iconWeight }) => ({
  fontFamily: '"Material Symbols Rounded"',
  fontWeight: "normal",
  fontStyle: "normal",
  lineHeight: 1,
  letterSpacing: "normal",
  textTransform: "none",
  whiteSpace: "nowrap",
  wordWrap: "normal",
  direction: "ltr",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  userSelect: "none",
  fontSize: iconSize,
  width: iconSize,
  height: iconSize,
  fontVariationSettings: `"FILL" ${iconFilled ? 1 : 0}, "wght" ${iconWeight}, "GRAD" 0, "opsz" ${iconSize}`,
}));

export const AppIcon = memo(function AppIcon({
  name,
  size = 20,
  filled = false,
  weight = 400,
  className,
}: AppIconProps) {
  const Icon = icons[name];
  if (Icon) return <Icon size={size} strokeWidth={weight >= 600 ? 2.25 : 1.8} fill={filled && (name === "star" || name === "play_arrow" || name === "stop") ? "currentColor" : "none"} className={className} aria-hidden="true" focusable="false" />;
  return (
    <Glyph
      iconSize={size}
      iconFilled={filled}
      iconWeight={weight}
      className={className}
      aria-hidden="true"
    >
      {name}
    </Glyph>
  );
});
