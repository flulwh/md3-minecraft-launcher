import { Dynamic } from "solid-js/web";
import { splitProps } from "solid-js";
import type { JSX } from "solid-js";

export type SxProps<Theme = any> = Record<string, any> | SxProps<Theme>[] | false | null | undefined;
const palette: Record<string, string> = {
  "text.primary": "var(--fabric-text)", "text.secondary": "var(--fabric-text-mid)", "text.disabled": "var(--fabric-text-dim)",
  "primary.main": "var(--fabric-text)", "primary.container": "var(--fabric-raised)", "primary.contrastText": "var(--fabric-page)",
  "error.main": "var(--fabric-danger)", "error.light": "var(--fabric-danger)", "error.dark": "var(--fabric-danger)", "error.container": "color-mix(in srgb, var(--fabric-danger) 16%, transparent)",
  "success.main": "var(--fabric-success)", "success.light": "var(--fabric-success)", "success.onContainer": "var(--fabric-success)", "warning.main": "var(--fabric-warning)", "warning.container": "color-mix(in srgb, var(--fabric-warning) 16%, transparent)", "info.main": "var(--fabric-info)", "tertiary.main": "var(--fabric-success)", "primary.onContainer": "var(--fabric-text)", "secondary.container": "var(--fabric-raised)", "secondary.onContainer": "var(--fabric-text)", "error.onContainer": "var(--fabric-danger)",
  "background.paper": "var(--fabric-surface)", "background.default": "var(--fabric-page)", "divider": "var(--fabric-line)",
  "action.hover": "var(--fabric-raised)", "action.selected": "var(--fabric-raised-hi)", "action.disabled": "var(--fabric-muted)",
  surfaceContainerLowest: "var(--fabric-page)", surfaceContainerLow: "var(--fabric-surface)", surfaceContainer: "var(--fabric-panel)", surfaceContainerHigh: "var(--fabric-raised)", surfaceContainerHighest: "var(--fabric-raised-hi)",
};
const aliases: Record<string, string> = { bgcolor: "background-color", backgroundColor: "background-color", borderRadius: "border-radius", fontSize: "font-size", fontWeight: "font-weight", lineHeight: "line-height", minWidth: "min-width", maxWidth: "max-width", minHeight: "min-height", maxHeight: "max-height", flexDirection: "flex-direction", alignItems: "align-items", justifyContent: "justify-content", whiteSpace: "white-space", zIndex: "z-index", textAlign: "text-align", overflowY: "overflow-y", overflowX: "overflow-x", gridTemplateColumns: "grid-template-columns" };
const directSpacing: Record<string, string> = { p: "padding", px: "padding-inline", py: "padding-block", pt: "padding-top", pr: "padding-right", pb: "padding-bottom", pl: "padding-left", m: "margin", mx: "margin-inline", my: "margin-block", mt: "margin-top", mr: "margin-right", mb: "margin-bottom", ml: "margin-left" };
const unitless = new Set(["fontWeight", "lineHeight", "opacity", "flex", "flexGrow", "flexShrink", "order", "zIndex", "zoom", "scale", "tabSize"]);
const colorKeys = new Set(["color", "bgcolor", "backgroundColor", "background-color", "borderColor", "border-color", "outlineColor", "fill", "stroke"]);
const px = (v: any) => typeof v === "number" ? `${v}px` : v;
const spacing = (v: any) => typeof v === "number" ? `${v * 8}px` : v;
function resolve(value: any, key?: string): any {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const width = typeof window !== "undefined" ? window.innerWidth : 1280;
    return value.xl ?? (width >= 1200 ? value.lg : undefined) ?? (width >= 900 ? value.md : undefined) ?? (width >= 600 ? value.sm : undefined) ?? value.xs ?? value.default;
  }
  if (typeof value !== "string") return value;
  const mapped = palette[value];
  if (mapped !== undefined) return mapped;
  // Only dotted color shorthand tokens are palette lookups. CSS values such as
  // linear-gradient(...), rgb(... / .5), url(... .jpg) and -.04em are literals.
  if (key && colorKeys.has(key) && value.includes(".") && !/^(#|rgb|hsl|color\(|color-mix|var\(|currentColor|transparent)/.test(value)) return undefined;
  return value;
}
function flatten(input: any): Record<string, any> {
  const out: Record<string, any> = {};
  for (const item of Array.isArray(input) ? input : [input]) {
    if (!item || typeof item !== "object") continue;
    for (const [key, raw] of Object.entries(item)) {
      if (key.startsWith("&") || key.startsWith("@")) continue;
      const val = resolve(raw, key);
      if (val === undefined) continue;
      const target = directSpacing[key] ?? aliases[key] ?? key.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`);
      const scaled = directSpacing[key] || key === "gap" || key === "columnGap" || key === "rowGap"
        ? spacing(val)
        : (key === "borderRadius" ? (typeof val === "number" ? `${val * 4}px` : val)
          : (key === "border" && typeof val === "number" ? `${val}px solid var(--fabric-line)`
            : (unitless.has(key) ? val : px(val))));
      out[target] = scaled;
    }
  }
  return out;
}
export function sxToStyle(sx: SxProps): Record<string, any> { return flatten(sx); }
export function mergeStyles(...styles: any[]): Record<string, any> { return Object.assign({}, ...styles.map(sxToStyle)); }

// Solid has no runtime style system; nested MUI-style selectors (&:hover,
// &.active, & .MuiButton-contained, ...) are compiled into one shared head sheet.
const sxRuleTexts = new Map<string, string>();
let sxStyleEl: HTMLStyleElement | null = null;
let sxStyleText = "";
function hashCss(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  return (hash >>> 0).toString(36);
}
function flushSxStyleEl(): void {
  if (typeof document === "undefined" || !document.head) return;
  const text = [...sxRuleTexts.values()].join("\n");
  if (!sxStyleEl || !sxStyleEl.isConnected) {
    sxStyleEl = document.createElement("style");
    sxStyleEl.dataset.fabricSx = "true";
    document.head.appendChild(sxStyleEl);
    sxStyleText = "";
  }
  if (text === sxStyleText) return;
  sxStyleEl.textContent = text;
  sxStyleText = text;
}
function nestedSxClass(sx: SxProps): string {
  if (typeof document === "undefined") return "";
  const rules: Array<{ selector: string; css: string }> = [];
  for (const item of Array.isArray(sx) ? sx : [sx]) {
    if (!item || typeof item !== "object") continue;
    for (const [key, raw] of Object.entries(item)) {
      if (!key.startsWith("&") || !raw || typeof raw !== "object") continue;
      const decls = flatten(raw);
      const css = Object.entries(decls).map(([prop, value]) => `${prop}:${String(value)} !important`).join(";");
      if (css) rules.push({ selector: key, css });
    }
  }
  if (!rules.length) return "";
  const template = rules.map(({ selector, css }) => `${selector.replace(/&/g, ".__SX__")}{${css}}`).join("\n");
  const name = `fabric-sx-${hashCss(template)}`;
  if (!sxRuleTexts.has(name)) sxRuleTexts.set(name, template.replace(/__SX__/g, name));
  flushSxStyleEl();
  return name;
}
export function FabricSurface(props: any): JSX.Element {
  const [local, rest] = splitProps(props, ["as", "component", "sx", "class", "className", "style", "children", "elevation", "square", "variant", "disableGutters"]);
  const element = () => local.as ?? local.component ?? "div";
  const style = () => ({ ...sxToStyle(local.sx), ...(local.style ?? {}) });
  const classes = () => [local.class, local.className, nestedSxClass(local.sx)].filter(Boolean).join(" ");
  return <Dynamic component={element()} {...rest} class={classes()} style={style()}>{local.children}</Dynamic>;
}
