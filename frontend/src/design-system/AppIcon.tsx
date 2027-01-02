import {
  Anvil, Box, ChartNoAxesColumn, CircleX, Languages, ListTodo, Minus, OctagonAlert, Radio, ScrollText,
  Server, Settings, ShoppingBag, Toolbox, Wrench,
  Archive, ArrowDownToLine, ArrowLeft, ArrowLeftRight, ArrowRight, Boxes, Check, ChevronDown, ChevronRight, Circle,
  CircleAlert, CircleCheck, CircleHelp, CircleUserRound, Cloud, CloudOff, ClipboardCheck, Clock, CloudDownload, Coffee,
  Compass, Copy, Download, EllipsisVertical, ExternalLink, FileArchive, FileCode2, FileText, Flame,
  FolderOpen, Gamepad2, Globe, Grid2X2, Hammer, HardDrive, HeartPulse, House, Image, Inbox,
  Info, LayoutDashboard, LayoutGrid, Link, List, ListChecks, LoaderCircle, LogIn, MemoryStick, Menu,
  Moon, Package, Palette, PanelLeftClose, Pause, Play, Plus, Power, Puzzle, ReceiptText,
  RefreshCw, RotateCcw, Rocket, Search, ShieldCheck, SlidersHorizontal, Sparkles, Sprout, Square,
  SquareDashed, Star, Store, Sun, SunMoon, Tag, Terminal, Trash2, TriangleAlert,
  Upload, UserRound, UserRoundPlus, UsersRound, WandSparkles, WifiOff, X, Zap, Shield, SearchX,
  UserRoundMinus, Lock, LockOpen, Ban, Gauge, Bell, Layers, NotebookPen, History, Pencil,
} from "lucide-solid";
import type { LucideIcon } from "lucide-solid";
import { Dynamic } from "solid-js/web";

/**
 * One icon language for the whole launcher.
 *
 * Every glyph is a Lucide outline. Sizes snap to one compact scale and
 * fabric/polish/icons.css holds the rendered stroke near 1.25px even when a
 * stylesheet resizes the svg. One concept maps to one glyph: instances and
 * modpacks are a cube, settings a gear, repair a wrench, the market a bag. Legacy Material names are kept as
 * aliases while screens migrate, but an unknown name never falls back to a
 * font ligature (that used to print raw words such as "PUZZLE" when a glyph was
 * missing); it renders a neutral circle instead.
 */
const icons: Record<string, LucideIcon> = {
  account_circle: CircleUserRound,
  add: Plus,
  archive: Archive,
  arrow_back: ArrowLeft,
  arrow_forward: ArrowRight,
  article: FileText,
  auto_fix: WandSparkles,
  backup: FileArchive,
  backup_table: FileArchive,
  block: Ban,
  bell: Bell,
  collections: Layers,
  layers: Layers,
  notebook: NotebookPen,
  history: History,
  bolt: Zap,
  brightness_auto: SunMoon,
  build: Wrench,
  forge: Anvil,
  handyman: SlidersHorizontal,
  cancel: CircleX,
  check: Check,
  check_circle: CircleCheck,
  chevron_right: ChevronRight,
  close: X,
  cloud_download: CloudDownload,
  code: FileCode2,
  coffee: Coffee,
  content_copy: Copy,
  copy_all: Copy,
  crop_square: Square,
  dark_mode: Moon,
  delete: Trash2,
  delete_sweep: Trash2,
  description: FileText,
  download: Download,
  edit: Pencil,
  downloading: ListTodo,
  error: CircleAlert,
  explore: Compass,
  expand_more: ChevronDown,
  extension: Puzzle,
  external: ExternalLink,
  fact_check: ClipboardCheck,
  file_download: Download,
  filter_none: Copy,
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
  report: OctagonAlert,
  restore: RotateCcw,
  rocket_launch: Rocket,
  rocket: Rocket,
  schedule: Clock,
  search: Search,
  settings: Settings,
  space_dashboard: LayoutDashboard,
  sparkles: Sparkles,
  sports_esports: Gamepad2,
  star: Star,
  stop: Square,
  storefront: ShoppingBag,
  swap_horiz: ArrowLeftRight,
  sync: RefreshCw,
  terminal: Terminal,
  tune: SlidersHorizontal,
  upload_file: Upload,
  view_in_ar: Boxes,
  view_list: List,
  warning: TriangleAlert,
  whatshot: Flame,
  widgets: Box,
  package_2: Box,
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
  remove: Minus,
  minimize: Minus,
  podcasts: Radio,
  translate: Languages,
  server: Server,
  datapack: ScrollText,
  toolbox: Toolbox,
  /* Names used by the shell's Glyph set, so call sites can switch over. */
  cube: Box,
  mods: Puzzle,
  bag: ShoppingBag,
  gear: Settings,
  play: Play,
  bars: ChartNoAxesColumn,
};

export interface AppIconProps {
  name: string;
  size?: number;
  /** Solid fill for the few glyphs where it reads better (star, play, stop). */
  filled?: boolean;
  /** 600 and above draws a slightly heavier stroke. */
  weight?: number;
  className?: string;
  class?: string;
}

const FILLABLE = new Set(["star", "play_arrow", "play", "stop", "bolt", "whatshot", "flame", "local_fire_department"]);

/** Compact size scale; odd legacy sizes snap to the nearest step. */
function snapSize(size: number): number {
  if (size < 10 || size > 32) return size;
  if (size <= 12) return 12;
  if (size <= 15) return 14;
  if (size <= 17) return 16;
  if (size <= 19) return 18;
  if (size <= 22) return 20;
  return 24;
}

/** Stroke in viewBox units for contexts without icons.css. */
function strokeFor(size: number, heavy: boolean): number {
  const px = size <= 12 ? 1.15 : size <= 16 ? 1.25 : size <= 20 ? 1.4 : 1.6;
  return Math.round(((heavy ? px + 0.25 : px) * 24 / size) * 100) / 100;
}

export function AppIcon(props: AppIconProps) {
  const solid = () => Boolean(props.filled && FILLABLE.has(props.name));
  const size = () => snapSize(props.size ?? 16);
  const heavy = () => props.weight !== undefined && props.weight >= 600;
  const classes = () => ["app-icon", solid() && "app-icon--filled", heavy() && "app-icon--heavy", props.class ?? props.className].filter(Boolean).join(" ");
  return (
    <Dynamic
      component={Object.hasOwn(icons, props.name) ? icons[props.name] : Circle}
      size={size()}
      strokeWidth={strokeFor(size(), heavy())}
      fill={solid() ? "currentColor" : "none"}
      class={classes()}
      data-icon={props.name}
      aria-hidden="true"

    />
  );
}
