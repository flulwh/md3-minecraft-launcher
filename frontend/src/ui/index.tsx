import { createContext, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, splitProps, useContext, type JSX } from "solid-js";
import type { Theme as SuidTheme, Palette as SuidPalette } from "@suid/material/styles";
import { uiStore } from "../stores/uiStore";
import type { ThemeMode } from "../stores/uiStore";

export type Theme = SuidTheme;
export type Palette = SuidPalette;
export type ThemeOptions = Record<string, unknown>;
export type SxProps<_T = unknown> = unknown;

import Suid_Alert from "@suid/material/Alert";
export const Alert = Suid_Alert as unknown as (props: any) => JSX.Element;
import Suid_Avatar from "@suid/material/Avatar";
export const Avatar = Suid_Avatar as unknown as (props: any) => JSX.Element;
import Suid_Box from "@suid/material/Box";
export const Box = Suid_Box as unknown as (props: any) => JSX.Element;
import Suid_Button from "@suid/material/Button";
export const Button = Suid_Button as unknown as (props: any) => JSX.Element;
import Suid_Card from "@suid/material/Card";
export const Card = ((props: any) => {
  const [local, rest] = splitProps(props, ["component"]);
  return <Suid_Card as={local.component} {...rest} />;
}) as unknown as (props: any) => JSX.Element;
import Suid_Chip from "@suid/material/Chip";
export const Chip = Suid_Chip as unknown as (props: any) => JSX.Element;
import Suid_CircularProgress from "@suid/material/CircularProgress";
export const CircularProgress = Suid_CircularProgress as unknown as (props: any) => JSX.Element;
export { default as CssBaseline } from "@suid/material/CssBaseline";
export { default as Dialog } from "@suid/material/Dialog";
export { default as DialogActions } from "@suid/material/DialogActions";
export { default as DialogContent } from "@suid/material/DialogContent";
export { default as DialogContentText } from "@suid/material/DialogContentText";
export { default as DialogTitle } from "@suid/material/DialogTitle";
import Suid_Divider from "@suid/material/Divider";
export const Divider = Suid_Divider as unknown as (props: any) => JSX.Element;
export { default as FormControl } from "@suid/material/FormControl";
export { default as GlobalStyles } from "@suid/material/GlobalStyles";
import Suid_IconButton from "@suid/material/IconButton";
export const IconButton = Suid_IconButton as unknown as (props: any) => JSX.Element;
export { default as InputAdornment } from "@suid/material/InputAdornment";
export { default as InputBase } from "@suid/material/InputBase";
import Suid_LinearProgress from "@suid/material/LinearProgress";
export const LinearProgress = Suid_LinearProgress as unknown as (props: any) => JSX.Element;
import Suid_List from "@suid/material/List";
export const List = Suid_List as unknown as (props: any) => JSX.Element;
import Suid_ListItemButton from "@suid/material/ListItemButton";
export const ListItemButton = Suid_ListItemButton as unknown as (props: any) => JSX.Element;
import Suid_ListItemIcon from "@suid/material/ListItemIcon";
export const ListItemIcon = Suid_ListItemIcon as unknown as (props: any) => JSX.Element;
export { default as Menu } from "@suid/material/Menu";
export { default as MenuItem } from "@suid/material/MenuItem";
import Suid_Paper from "@suid/material/Paper";
export const Paper = ((props: any) => {
  const [local, rest] = splitProps(props, ["component"]);
  return <Suid_Paper as={local.component} {...rest} />;
}) as unknown as (props: any) => JSX.Element;
export { default as Select } from "@suid/material/Select";
import Suid_Skeleton from "@suid/material/Skeleton";
export const Skeleton = Suid_Skeleton as unknown as (props: any) => JSX.Element;
import Suid_Stack from "@suid/material/Stack";
export const Stack = Suid_Stack as unknown as (props: any) => JSX.Element;
import Suid_Switch from "@suid/material/Switch";
export const Switch = Suid_Switch as unknown as (props: any) => JSX.Element;
export { default as TextField } from "@suid/material/TextField";
import Suid_ToggleButton from "@suid/material/ToggleButton";
export const ToggleButton = Suid_ToggleButton as unknown as (props: any) => JSX.Element;
import Suid_ToggleButtonGroup from "@suid/material/ToggleButtonGroup";
export const ToggleButtonGroup = Suid_ToggleButtonGroup as unknown as (props: any) => JSX.Element;
import Suid_Typography from "@suid/material/Typography";
export const Typography = Suid_Typography as unknown as (props: any) => JSX.Element;
export { createTheme, ThemeProvider, styled, alpha, useTheme } from "@suid/material/styles";

/* ---------- Local replacements for components SUID does not ship ---------- */

export function Tooltip(props: {
  title?: JSX.Element | string;
  children?: JSX.Element;
  [key: string]: unknown;
}): JSX.Element {
  return (
    <span class="ui-tooltip" title={typeof props.title === "string" ? props.title : undefined} style={{ display: "inline-flex", "align-items": "center" }}>
      {props.children}
    </span>
  );
}

export function Slider(props: {
  id?: string;
  value?: number;
  onChange?: (event: Event, value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  marks?: unknown;
  valueLabelDisplay?: string;
  disabled?: boolean;
  sx?: unknown;
  [key: string]: unknown;
}): JSX.Element {
  return (
    <input
      type="range"
      id={props.id}
      value={props.value ?? 0}
      min={props.min ?? 0}
      max={props.max ?? 100}
      step={props.step ?? 1}
      disabled={props.disabled}
      style={{ flex: 1, width: "100%", "accent-color": "var(--mui-palette-primary-main, #315b9a)" }}
      onInput={(e) => props.onChange?.(e, Number(e.currentTarget.value))}
    />
  );
}

export function Snackbar(props: {
  open?: boolean;
  message?: JSX.Element | string;
  children?: JSX.Element;
  autoHideDuration?: number;
  onClose?: (event?: Event, reason?: string) => void;
  anchorOrigin?: unknown;
  sx?: unknown;
}): JSX.Element {
  onMount(() => {
    if (props.autoHideDuration && props.open) {
      const t = window.setTimeout(() => props.onClose?.(), props.autoHideDuration);
      onCleanup(() => window.clearTimeout(t));
    }
  });
  return (
    <Show when={props.open}>
      <div class="ui-snackbar" role="status" style={{ position: "fixed", "z-index": "1400", left: "50%", transform: "translateX(-50%)", bottom: "24px", padding: "10px 18px", "border-radius": "8px", background: "#323232", color: "#fff", "box-shadow": "0 4px 16px rgba(0,0,0,.3)" }}>
        {props.children ?? props.message}
      </div>
    </Show>
  );
}

interface TabsContextValue {
  selected: () => unknown;
  select: (value: unknown) => void;
}
const TabsContext = createContext<TabsContextValue>();

export function Tabs(props: {
  value?: unknown;
  onChange?: (event: unknown, value: unknown) => void;
  children?: JSX.Element;
  sx?: unknown;
  centered?: boolean;
  variant?: string;
}): JSX.Element {
  const ctx: TabsContextValue = {
    selected: () => props.value,
    select: (value) => props.onChange?.({}, value),
  };
  return (
    <TabsContext.Provider value={ctx}>
      <div role="tablist" class="ui-tabs" style={{ display: "flex", gap: "4px", "border-bottom": "1px solid var(--mui-palette-divider, #ddd)", "justify-content": props.centered ? "center" : "flex-start" }}>
        {props.children}
      </div>
    </TabsContext.Provider>
  );
}

export function Tab(props: {
  value?: unknown;
  label?: JSX.Element | string;
  icon?: JSX.Element;
  iconPosition?: string;
  disabled?: boolean;
  sx?: unknown;
  [key: string]: unknown;
}): JSX.Element {
  const ctx = useContext(TabsContext);
  const selected = () => ctx?.selected() === props.value;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected()}
      disabled={props.disabled}
      onClick={() => ctx?.select(props.value)}
      style={{
        display: "inline-flex", "align-items": "center", gap: "6px", border: "none", cursor: "pointer",
        padding: "8px 14px", background: "transparent", color: selected() ? "var(--mui-palette-primary-main, #315b9a)" : "inherit",
        "border-bottom": selected() ? "2px solid var(--mui-palette-primary-main, #315b9a)" : "2px solid transparent",
        "font-family": "inherit", "font-size": "0.875rem", "font-weight": selected() ? "600" : "400",
      }}
    >
      {props.icon}
      {props.label}
    </button>
  );
}

export function Accordion(props: {
  children?: JSX.Element;
  defaultExpanded?: boolean;
  elevation?: number;
  sx?: unknown;
  [key: string]: unknown;
}): JSX.Element {
  return (
    <details class="ui-accordion" open={props.defaultExpanded} style={{ border: "1px solid var(--mui-palette-divider, #ddd)", "border-radius": "8px" }}>
      {props.children}
    </details>
  );
}

export function AccordionSummary(props: {
  children?: JSX.Element;
  expandIcon?: JSX.Element;
  sx?: unknown;
  [key: string]: unknown;
}): JSX.Element {
  return (
    <summary class="ui-accordion-summary" style={{ cursor: "pointer", padding: "10px 16px", "list-style": "none", display: "flex", "align-items": "center", "justify-content": "space-between" }}>
      <span>{props.children}</span>
      <span>{props.expandIcon}</span>
    </summary>
  );
}

export function AccordionDetails(props: {
  children?: JSX.Element;
  sx?: unknown;
  [key: string]: unknown;
}): JSX.Element {
  return <div class="ui-accordion-details" style={{ padding: "8px 16px 16px" }}>{props.children}</div>;
}

export function createFilterOptions<T>(config: { limit?: number; ignoreCase?: boolean; trim?: boolean } = {}) {
  return (options: readonly T[], params: { inputValue: string }): T[] => {
    const input = (params.inputValue ?? "").trim().toLowerCase();
    const labelOf = (o: T): string => {
      if (o !== null && typeof o === "object") {
        const rec = o as Record<string, unknown>;
        return String(rec.label ?? rec.name ?? rec.id ?? rec.title ?? "");
      }
      return String(o);
    };
    const list = (options as T[]).filter((o) => labelOf(o).toLowerCase().includes(input));
    return config.limit ? list.slice(0, config.limit) : list;
  };
}

export function Autocomplete<T>(props: {
  id?: string;
  label?: string;
  placeholder?: string;
  options?: readonly T[];
  value?: T | null;
  onChange?: (value: T | null) => void;
  getOptionLabel?: (option: T) => string;
  filterOptions?: (options: readonly T[], params: { inputValue: string }) => T[];
  disabled?: boolean;
  renderInput?: unknown;
  renderOption?: unknown;
  slotProps?: unknown;
  sx?: unknown;
  [key: string]: unknown;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [inputValue, setInputValue] = createSignal("");
  const labelOf = (o: T): string => (props.getOptionLabel ? props.getOptionLabel(o) : String(o));
  createEffect(() => {
    const v = props.value;
    setInputValue(v === null || v === undefined ? "" : labelOf(v));
  });
  const shown = createMemo<T[]>(() => {
    const opts = props.options ?? [];
    const iv = inputValue();
    if (props.filterOptions) return props.filterOptions(opts, { inputValue: iv });
    if (!iv) return opts as T[];
    return (opts as T[]).filter((o) => labelOf(o).toLowerCase().includes(iv.toLowerCase()));
  });
  return (
    <div class="ui-autocomplete" style={{ position: "relative" }}>
      <input
        id={props.id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open()}
        disabled={props.disabled}
        placeholder={props.placeholder}
        value={inputValue()}
        style={{ width: "100%", padding: "8px 10px", "box-sizing": "border-box", "font-family": "inherit", "font-size": "0.9375rem", border: "1px solid var(--mui-palette-divider, #ccc)", "border-radius": "6px" }}
        onInput={(e) => { setInputValue(e.currentTarget.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
      />
      <Show when={open() && !props.disabled}>
        <ul role="listbox" style={{ position: "absolute", top: "100%", left: 0, right: 0, "z-index": "1300", margin: "2px 0 0", padding: "4px", "max-height": "320px", "overflow-y": "auto", "list-style": "none", background: "var(--mui-palette-background-paper, #fff)", border: "1px solid var(--mui-palette-divider, #ddd)", "border-radius": "6px", "box-shadow": "0 4px 16px rgba(0,0,0,.18)" }}>
          <For each={shown()}>
            {(o) => (
              <li role="option" style={{ padding: "8px 10px", cursor: "pointer", "border-radius": "4px" }} onMouseDown={(e) => e.preventDefault()} onClick={() => { props.onChange?.(o); setOpen(false); }}>
                {labelOf(o)}
              </li>
            )}
          </For>
          <Show when={shown().length === 0}>
            <li style={{ padding: "8px 10px", color: "var(--mui-palette-text-secondary, #888)" }}>无匹配项</li>
          </Show>
        </ul>
      </Show>
    </div>
  );
}

export function useColorScheme() {
  return {
    mode: () => uiStore((s) => s.mode)(),
    setMode: (m: ThemeMode) => uiStore((s) => s.setMode)(m),
  };
}