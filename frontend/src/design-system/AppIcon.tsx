import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, Box, Boxes, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleHelp, ClipboardCheck, Clock, Compass, Copy, Download, EllipsisVertical, ExternalLink, FileArchive, FileCode2, FolderOpen, Gamepad2, Grid2X2, Hammer, HardDrive, HeartPulse, Home, Info, LayoutDashboard, List, LoaderCircle, LogIn, Menu, Minus, Package, PanelLeftClose, Pause, Play, Plus, Power, Puzzle, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, Square, Star, Terminal, Trash2, Upload, UserRound, UserRoundPlus, UsersRound, X } from "lucide-solid";
import type { LucideIcon } from "lucide-solid";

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

export function AppIcon(props: AppIconProps) {
  const Icon = () => icons[props.name];
  const reduced = () => props.weight !== undefined && props.weight >= 600;
  return (
    <>
      {Icon() ? (() => {
        const C = Icon()!;
        return <C size={props.size ?? 20} strokeWidth={reduced() ? 2.25 : 1.8}
          fill={props.filled && (props.name === "star" || props.name === "play_arrow" || props.name === "stop") ? "currentColor" : "none"}
          class={props.className ?? ""} aria-hidden="true" />;
      })() : (
        <span
          class={props.className}
          aria-hidden="true"
          style={{
            "font-family": '"Material Symbols Rounded"',
            "font-weight": "normal",
            "font-style": "normal",
            "line-height": 1,
            "letter-spacing": "normal",
            "text-transform": "none",
            "white-space": "nowrap",
            "word-wrap": "normal",
            direction: "ltr",
            display: "inline-flex",
            "align-items": "center",
            "justify-content": "center",
            "user-select": "none",
            "font-size": `${props.size ?? 20}px`,
            width: `${props.size ?? 20}px`,
            height: `${props.size ?? 20}px`,
            "font-variation-settings": `"FILL" ${props.filled ? 1 : 0}, "wght" ${props.weight ?? 400}, "GRAD" 0, "opsz" ${props.size ?? 20}`,
          }}
        >
          {props.name}
        </span>
      )}
    </>
  );
}