import {
  Archive, ArrowDownToLine, ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, Box, Boxes, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleAlert, CircleCheck, CircleHelp, CircleUserRound, Cloud, CloudOff,
  ClipboardCheck, Clock, CloudDownload, Coffee, Compass, Copy, Download, Ellipsis, EllipsisVertical, ExternalLink,
  FileArchive, FileCode2, FileText, Flame, Flag, FolderOpen, Gamepad2, Globe, Grid2X2, Hammer, HardDrive, HeartPulse,
  House, Image, Inbox, Info, LayoutDashboard, LayoutGrid, Link, List, ListChecks, LoaderCircle, LogIn, MemoryStick, Menu,
  Minus, Moon, Package, Palette, PanelLeftClose, Pause, Play, Plus, Power, Puzzle, ReceiptText, RefreshCw,
  RotateCcw, Rocket, Search, Settings2, ShieldCheck, Ship, SlidersHorizontal, Sparkles, Sprout, Square, SquareDashed,
  Star, Store, Sun, SunMoon, Table2, Tag, Terminal, Trash2, TriangleAlert, Upload, UserRound, UserRoundPlus,
  UsersRound, WandSparkles, WifiOff, X, Zap, Shield, SearchX, UserRoundMinus, Lock, LockOpen,
  Ban, Gauge, Bell, Bookmark, Layers, Timer, ChartNoAxesColumn, NotebookPen, History, Pencil,
} from "lucide-solid";
import type { LucideIcon } from "lucide-solid";
import { Dynamic } from "solid-js/web";

/**
 * One icon language for the whole launcher.
 *
 * Fabric Kit deliberately keeps icons quiet, so the app uses Lucide's 1.75px
 * stroke at the same optical size everywhere. Legacy Material names are kept as
 * aliases while screens migrate, but an unknown name never falls back to a
 * font ligature (that used to print raw words such as "PUZZLE" when a glyph was
 * missing); it renders a neutral circle instead.
 */
const icons: Record<string, LucideIcon> = {
  account_circle: CircleUserRound,
  add: Plus,
  archive: Archive,
  arrow_back: ArrowLeft,
  arrow_down: ArrowDown,
  arrow_forward: ArrowRight,
  arrow_up: ArrowUp,
  article: FileText,
  auto_fix: WandSparkles,
  backup: FileArchive,
  backup_table: Table2,
  block: Ban,
  bell: Bell,
  bookmark: Bookmark,
  collections: Layers,
  chart: ChartNoAxesColumn,
  notebook: NotebookPen,
  timer: Timer,
  history: History,
  bolt: Zap,
  brightness_auto: SunMoon,
  build: Hammer,
  cancel: X,
  check: Check,
  check_circle: CircleCheck,
  chevron_right: ChevronRight,
  chevron_left: ChevronLeft,
  close: X,
  cloud_download: CloudDownload,
  code: FileCode2,
  coffee: Coffee,
  content_copy: Copy,
  copy_all: Copy,
  crop_square: Square,
  dark_mode: Moon,
  delete: Trash2,
  delete_forever: Trash2,
  delete_sweep: Trash2,
  deployed_code: Box,
  description: FileText,
  download: Download,
  edit: Pencil,
  downloading: ArrowDownToLine,
  error: CircleAlert,
  explore: Compass,
  expand_more: ChevronDown,
  extension: Puzzle,
  external: ExternalLink,
  fact_check: ClipboardCheck,
  file_download: Download,
  filter_none: SquareDashed,
  folder_open: FolderOpen,
  grass: Sprout,
  grid_view: Grid2X2,
  group: UsersRound,
  hard_drive: HardDrive,
  healing: HeartPulse,
  health_and_safety: ShieldCheck,
  home: House,
  image: Image,
  inbox: Inbox,
  info: Info,
  label: Tag,
  left_panel_close: PanelLeftClose,
  light_mode: Sun,
  list_alt: ListChecks,
  local_fire_department: Flame,
  login: LogIn,
  maximize: Square,
  memory: MemoryStick,
  menu: Menu,
  more_horiz: Ellipsis,
  more_vert: EllipsisVertical,
  open_in_new: ExternalLink,
  palette: Palette,
  pause: Pause,
  person: UserRound,
  person_add: UserRoundPlus,
  play_arrow: Play,
  power_settings_new: Power,
  progress_activity: LoaderCircle,
  public: Globe,
  puzzle: Puzzle,
  receipt_long: ReceiptText,
  refresh: RefreshCw,
  report: Flag,
  restore: RotateCcw,
  rocket_launch: Rocket,
  schedule: Clock,
  search: Search,
  settings: Settings2,
  ship: Ship,
  space_dashboard: LayoutDashboard,
  sparkles: Sparkles,
  sports_esports: Gamepad2,
  star: Star,
  stop: Square,
  storefront: Store,
  swap_horiz: ArrowLeftRight,
  sync: RefreshCw,
  terminal: Terminal,
  tune: SlidersHorizontal,
  upload_file: Upload,
  view_in_ar: Boxes,
  view_list: List,
  warning: TriangleAlert,
  whatshot: Flame,
  widgets: LayoutGrid,
  package_2: Package,
  help: CircleHelp,
  shield: Shield,
  speed: Gauge,
  verified_user: ShieldCheck,
  cloud: Cloud,
  cloud_off: CloudOff,
  wifi_off: WifiOff,
  person_off: UserRoundMinus,
  search_off: SearchX,
  lock: Lock,
  lock_open: LockOpen,
  flame: Flame,
  link: Link,
};

export interface AppIconProps {
  name: string;
  size?: number;
  /** Solid fill for the few glyphs where it reads better (star, play, stop). */
  filled?: boolean;
  /** Retained for legacy call sites; Fabric draws every icon at one weight. */
  weight?: number;
  className?: string;
  class?: string;
}

export function AppIcon(props: AppIconProps) {
  const solid = () => props.filled && ["star", "play_arrow", "stop", "bolt", "whatshot"].includes(props.name);
  return (
    <Dynamic
      component={icons[props.name] ?? Circle}
      size={props.size ?? 18}
      strokeWidth={props.weight !== undefined && props.weight >= 600 ? 2.1 : 1.75}
      fill={solid() ? "currentColor" : "none"}
      class={props.class ?? props.className}
      aria-hidden="true"
    />
  );
}
