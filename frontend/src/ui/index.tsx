import { createContext, createEffect, createMemo, createSignal, For, Show, onCleanup, splitProps, useContext, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { FabricSurface, type SxProps } from "./fabric-sx";
import { Button, IconButton, Chip, Switch, LinearProgress, CircularProgress, Skeleton } from "./fabric-primitives";
import { InputAdornment, InputBase, TextField } from "./fabric-fields";
import { Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Tooltip, Snackbar } from "./fabric-overlays";
import { Select, MenuItem } from "./fabric-select";
import { uiStore, type ThemeMode } from "../stores/uiStore";
import "./compat.css";

export type { SxProps };
export { Button, IconButton, Chip, Switch, LinearProgress, CircularProgress, Skeleton, InputAdornment, InputBase, TextField, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Tooltip, Snackbar, Select, MenuItem };

const cx = (...names: unknown[]) => names.filter(Boolean).join(" ");
const styleWithSx = (sx: any) => sx;
const colorVars: Record<string, string> = { "text.primary": "var(--fabric-text)", "text.secondary": "var(--fabric-text-mid)", "text.disabled": "var(--fabric-text-dim)", "error.main": "var(--fabric-danger)", "success.main": "var(--fabric-success)", "warning.main": "var(--fabric-warning, #f5b942)", "info.main": "var(--fabric-info, #74b9ff)" };
const resolveResponsive = (value: any): any => { if (!value || typeof value !== "object" || Array.isArray(value)) return value; const width = typeof window === "undefined" ? 1280 : window.innerWidth; return value.xl ?? (width >= 1200 ? value.lg : undefined) ?? (width >= 900 ? value.md : undefined) ?? (width >= 600 ? value.sm : undefined) ?? value.xs ?? value.default; };

export function Box(props: any): JSX.Element { const [p, rest] = splitProps(props, ["component", "class", "className", "sx"]); return <FabricSurface {...rest} as={p.component ?? "div"} class={cx("fui-box", p.class, p.className)} sx={styleWithSx(p.sx)} />; }
export function Card(props: any): JSX.Element { return <FabricSurface {...props} as={props.component ?? "section"} data-interactive={props.onClick ? "true" : undefined} class={cx("fui-card", props.class, props.className)} sx={styleWithSx(props.sx)} />; }
export function Paper(props: any): JSX.Element { return <FabricSurface {...props} as={props.component ?? "div"} data-interactive={props.onClick ? "true" : undefined} class={cx("fui-paper", props.class, props.className)} sx={styleWithSx(props.sx)} />; }
export function Divider(props: any): JSX.Element { const [p, rest] = splitProps(props, ["class", "className", "sx"]); return <FabricSurface {...rest} as="hr" class={cx("fui-divider", p.class, p.className)} sx={p.sx} />; }
export function FormControl(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx", "fullWidth", "error", "variant", "size"]); return <FabricSurface {...rest} class={cx("fui-field", p.fullWidth && "fabric-input-full-width", p.class, p.className)} sx={p.sx}>{p.children}</FabricSurface>; }
export function Alert(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "severity", "icon", "action", "class", "className", "sx"]); return <FabricSurface {...rest} role="alert" class={cx("fui-alert", `fui-alert--${p.severity ?? "info"}`, p.class, p.className)} sx={p.sx}><Show when={p.icon}><span class="fui-alert__icon">{p.icon}</span></Show><span class="fui-alert__content">{p.children}</span><Show when={p.action}><span class="fui-alert__action">{p.action}</span></Show></FabricSurface>; }
export function List(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx", "dense"]); return <FabricSurface {...rest} as="ul" class={cx("fui-list", p.dense && "fui-list--dense", p.class, p.className)} sx={p.sx}>{p.children}</FabricSurface>; }
export function ListItemButton(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx", "selected", "component"]); return <FabricSurface {...rest} as={p.component ?? "button"} type={p.component ? undefined : "button"} class={cx("fui-list-item", p.selected && "is-selected", p.class, p.className)} sx={p.sx}>{p.children}</FabricSurface>; }
export function ListItemIcon(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx"]); return <FabricSurface {...rest} as="span" class={cx("fui-list-icon", p.class, p.className)} sx={p.sx}>{p.children}</FabricSurface>; }
export function Stack(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "direction", "spacing", "class", "className", "sx", "style"]); const direction = () => resolveResponsive(p.direction) ?? "column"; const gap = () => { const value = resolveResponsive(p.spacing); return typeof value === "number" ? `${value * 8}px` : value; }; return <FabricSurface {...rest} class={cx("fui-stack", `fui-stack--${direction()}`, p.class, p.className)} style={{ gap: gap(), ...(p.style ?? {}) }} sx={p.sx}>{p.children}</FabricSurface>; }

export function Typography(props: any): JSX.Element {
  const variantTag: Record<string, string> = { h1:"h1", h2:"h2", h3:"h3", h4:"h4", h5:"h5", h6:"h6", body1:"p", body2:"p", subtitle1:"p", subtitle2:"p", caption:"span", overline:"span" };
  const tag = () => props.component ?? variantTag[props.variant ?? "body1"] ?? "span";
  const [p, rest] = splitProps(props, ["children", "component", "variant", "class", "className", "sx", "noWrap", "color"]);
  return <FabricSurface {...rest} as={tag()} class={cx("fui-typography", `fui-typography--${p.variant ?? "body1"}`, p.noWrap && "fui-nowrap", p.class, p.className)} sx={p.sx} style={{ color: colorVars[p.color] ?? p.color, ...(p.noWrap ? { "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis" } : {}) }}>{p.children}</FabricSurface>;
}

export function Avatar(props: any): JSX.Element { return <span {...props} class={cx("fui-avatar", props.class, props.className)}>{props.children ?? props.alt?.slice(0, 1)}</span>; }

export function Menu(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["children", "open", "onClose", "anchorEl", "class", "className", "sx"]);
  const closeOnOutside = (event: MouseEvent) => { const target = event.target as Node; if (!(target instanceof HTMLElement) || !target.closest(".fui-menu")) p.onClose?.(event, "backdropClick"); };
  createEffect(() => { if (!p.open || typeof document === "undefined") return; document.addEventListener("mousedown", closeOnOutside); onCleanup(() => document.removeEventListener("mousedown", closeOnOutside)); });
  return <Show when={p.open}><FabricSurface {...rest} as="div" role="menu" class={cx("fui-menu", p.class, p.className)} style={menuPosition(p.anchorEl)} sx={p.sx}>{p.children}</FabricSurface></Show>;
}
function menuPosition(anchor: any): Record<string, string> { const el = typeof anchor === "function" ? anchor() : anchor; if (!(el instanceof HTMLElement)) return {}; const r = el.getBoundingClientRect(); return { position: "fixed", top: `${r.bottom + 4}px`, left: `${r.left}px`, "z-index": "1600" }; }

const ToggleGroupContext = createContext<any>();
export function ToggleButtonGroup(props: any): JSX.Element { return <ToggleGroupContext.Provider value={props}><div class={cx("fui-toggle-group", props.class, props.className)} role="group">{props.children}</div></ToggleGroupContext.Provider>; }
export function ToggleButton(props: any): JSX.Element { const group = useContext(ToggleGroupContext); const selected = () => group?.value === props.value || (Array.isArray(group?.value) && group.value.includes(props.value)); return <button {...props} type="button" aria-pressed={selected()} class={cx("fui-toggle", selected() && "is-selected", props.class, props.className)} onClick={(e) => { if (props.disabled) return; const next = group?.exclusive === false && Array.isArray(group.value) ? (selected() ? group.value.filter((v: any) => v !== props.value) : [...group.value, props.value]) : props.value; group?.onChange?.(e, next); props.onClick?.(e); }}>{props.children}</button>; }

export function Slider(props: { value?: number; defaultValue?: number; onChange?: (event: Event, value: number) => void; min?: number; max?: number; step?: number; [key: string]: any }): JSX.Element { const [p, rest] = splitProps(props, ["value", "defaultValue", "onChange", "min", "max", "step", "sx", "class", "className", "marks", "valueLabelDisplay"]); return <div class="fui-slider-wrap" style={styleWithSx(p.sx)}><input {...rest} type="range" min={p.min} max={p.max} step={p.step} value={p.value ?? p.defaultValue} class={cx("fui-slider", p.class, p.className)} onInput={(e) => p.onChange?.(e, Number(e.currentTarget.value))} onChange={(e) => p.onChange?.(e, Number(e.currentTarget.value))} /><Show when={Array.isArray(p.marks)}><div class="fui-slider-marks"><For each={p.marks}>{(mark: any) => <span>{typeof mark === "object" ? mark.label ?? mark.value : mark}</span>}</For></div></Show></div>; }

const TabsContext = createContext<any>();
export function Tabs(props: { value?: any; defaultValue?: any; onChange?: (event: Event, value: any) => void; [key: string]: any }): JSX.Element { const [p, rest] = splitProps(props, ["value", "defaultValue", "onChange", "children", "class", "className", "sx"]); const [value, setValue] = createSignal(p.value ?? p.defaultValue ?? 0); createEffect(() => { if (p.value !== undefined) setValue(p.value); }); return <TabsContext.Provider value={{ value, setValue, onChange: p.onChange }}><FabricSurface {...rest} role="tablist" class={cx("fui-tabs", p.class, p.className)} sx={p.sx}>{p.children}</FabricSurface></TabsContext.Provider>; }
export function Tab(props: any): JSX.Element { const tabs = useContext(TabsContext); const [p, rest] = splitProps(props, ["children", "label", "icon", "iconPosition", "value", "index", "class", "className", "onClick"]); const selected = () => tabs?.value() === (p.value ?? p.index ?? 0); return <button {...rest} type="button" role="tab" aria-selected={selected()} class={cx("fui-tab", selected() && "is-selected", p.class, p.className)} onClick={(e) => { const v = p.value ?? p.index ?? 0; tabs?.setValue(v); tabs?.onChange?.(e, v); p.onClick?.(e); }}>{p.icon}{p.label ?? p.children}</button>; }

export function Accordion(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx", "defaultExpanded", "expanded", "elevation"]); return <FabricSurface {...rest} as="details" class={cx("fui-accordion", p.class, p.className)} open={p.defaultExpanded ?? p.expanded} sx={p.sx}>{p.children}</FabricSurface>; }
export function AccordionSummary(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx", "expandIcon"]); return <FabricSurface {...rest} as="summary" class={cx("fui-accordion-summary", p.class, p.className)} sx={p.sx}><span>{p.children}</span><Show when={p.expandIcon}><span aria-hidden="true">{p.expandIcon}</span></Show></FabricSurface>; }
export function AccordionDetails(props: any): JSX.Element { const [p, rest] = splitProps(props, ["children", "class", "className", "sx"]); return <FabricSurface {...rest} as="div" class={cx("fui-accordion-details", p.class, p.className)} sx={p.sx}>{p.children}</FabricSurface>; }

export function Autocomplete<T = any>(props: { options?: T[]; getOptionLabel?: (option: T) => string; onChange?: (value: T | null) => void; onInput?: (event: InputEvent) => void; filterOptions?: (options: T[], state: { inputValue: string }) => T[]; [key: string]: any }): JSX.Element {
  const getLabel = (option: T) => String(props.getOptionLabel?.(option) ?? option ?? "");
  const [query, setQuery] = createSignal(props.value ? getLabel(props.value) : "");
  createEffect(() => { if (props.value != null) setQuery(getLabel(props.value)); });
  const options = () => { const source = props.options ?? []; return props.filterOptions ? props.filterOptions(source, { inputValue: query() }) : source.filter((option) => getLabel(option).toLowerCase().includes(query().toLowerCase())); };
  const label = () => props.renderInput ? undefined : props.label;
  const choose = (option: T | null) => { props.onChange?.(option); if (option != null) setQuery(getLabel(option)); };
  return <div class="fui-autocomplete"><input id={props.id} aria-label={label()} role="combobox" aria-expanded={Boolean(query() && options().length)} value={query()} placeholder={props.placeholder} disabled={props.disabled} onFocus={() => setQuery(query())} onInput={(e) => { setQuery(e.currentTarget.value); props.onInput?.(e); }} onKeyDown={(e) => { if (e.key === "Enter") choose(options()[0] ?? null); }} /> <Show when={query() && options().length}><div role="listbox" class="fui-autocomplete-list"><For each={options()}>{option => <button type="button" role="option" onClick={() => choose(option)}>{getLabel(option)}</button>}</For></div></Show></div>;
}
export function createFilterOptions<T = any>(config?: { limit?: number }): (options: T[], state: { inputValue: string }) => T[] { return (options, state) => options.filter((option: any) => { const label = String(option?.id ?? option?.label ?? option?.title ?? option?.name ?? option); return label.toLowerCase().includes(state.inputValue.toLowerCase()); }).slice(0, config?.limit); }

export type Theme = { palette?: Record<string, any> };
export const createTheme = (theme: Theme): Theme => theme;
export const styled = (Component: any) => (styles: any) => (props: any) => <Component {...props} sx={[props.sx, typeof styles === "function" ? styles(props) : styles]} />;
export const alpha = (color: string, opacity: number) => `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
export function useTheme(): Theme { return {}; }
export function useColorScheme() { return { mode: () => uiStore((s) => s.mode)(), setMode: (m: ThemeMode) => uiStore((s) => s.setMode)(m) }; }
export const CssBaseline = (props: any) => <>{props.children}</>;
export const GlobalStyles = (props: any) => <>{props.children}</>;
export const ThemeProvider = (props: any) => <>{props.children}</>;
export type { JSX };
