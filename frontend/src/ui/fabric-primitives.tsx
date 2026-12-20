import { createEffect, onCleanup, onMount, Show, splitProps, type JSX } from "solid-js";
import { FabricSurface } from "./fabric-sx";
import { mount } from "../lib/fabricui/mount";
import { Switch as SwitchEngine } from "../lib/fabricui/switch-engine";
import { Progress } from "../lib/fabricui/progress-engine";
import { start as startSkeleton } from "../lib/fabricui/skeleton-engine";
import "../components/fabricui/button.css";
import "../components/fabricui/badge.css";
import "../components/fabricui/switch.css";
import "../components/fabricui/progress.css";
import "../components/fabricui/skeleton.css";
import "./fabric-primitives.css";

const Surface = FabricSurface;
const cx = (...classes: unknown[]) => classes.filter(Boolean).join(" ");
const sxList = (...values: any[]) => values.flatMap(value => Array.isArray(value) ? value : [value]).filter(value => value != null);
const length = (value: number | string | undefined) => typeof value === "number" ? `${value}px` : value;

export function Button(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["component", "children", "variant", "size", "color", "startIcon", "endIcon", "class", "className", "sx", "fullWidth", "disableElevation", "disableRipple"]);
  const variant = () => p.color === "error" ? "danger" : ({ contained: "primary", outlined: "ghost", text: "soft" } as Record<string, string>)[p.variant ?? "text"] ?? p.variant;
  const size = () => ({ small: "sm", medium: "md", large: "lg" } as Record<string, string>)[p.size ?? "medium"] ?? p.size;
  return <Surface as={p.component ?? "button"} type={p.component ? undefined : "button"} {...rest}
    class={cx("fui fui-btn MuiButton-root", `fui-btn--${variant()}`, `fui-btn--${size()}`, `MuiButton-${p.variant ?? "text"}`, p.class, p.className)}
    sx={sxList(p.fullWidth ? { width: "100%" } : undefined, p.sx)}><Show when={p.startIcon}><span class="fabric-button-icon">{p.startIcon}</span></Show>{p.children}<Show when={p.endIcon}><span class="fabric-button-icon">{p.endIcon}</span></Show></Surface>;
}

export function IconButton(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["component", "children", "size", "color", "sx", "class", "className", "disableRipple"]);
  return <Surface as={p.component ?? "button"} type={p.component ? undefined : "button"} {...rest} class={cx("fui fui-btn fui-btn--soft fabric-icon-button", p.size === "small" && "fui-btn--sm", p.color === "error" && "fui-btn--danger", p.class, p.className)} sx={p.sx}>{p.children}</Surface>;
}

export function Chip(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["label", "children", "icon", "onDelete", "onClick", "clickable", "disabled", "size", "color", "variant", "sx", "class", "className"]);
  const look = () => p.color === "error" ? "danger" : p.color === "success" ? "success" : p.variant === "outlined" ? "outline" : "default";
  return <Surface as="span" {...rest} class={cx("fui fui-badge badge", `badge--${look()}`, p.size === "small" && "badge--sm", p.class, p.className)} sx={p.sx}
    role={p.onClick ? "button" : undefined} tabIndex={p.onClick && !p.disabled ? 0 : undefined} aria-disabled={p.disabled || undefined}
    onClick={(e: MouseEvent) => { if (!p.disabled) p.onClick?.(e); }} onKeyDown={(e: KeyboardEvent) => { if (p.onClick && !p.disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); p.onClick(e); } }}>
    <Show when={p.icon}><span class="MuiChip-icon fabric-button-icon">{p.icon}</span></Show><span class="MuiChip-label">{p.label ?? p.children}</span>
    <Show when={p.onDelete}><button class="badge__remove" type="button" disabled={p.disabled} aria-label={`移除${typeof p.label === "string" ? ` ${p.label}` : "标签"}`} onClick={(e) => { e.stopPropagation(); p.onDelete?.(e); }}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></Show>
  </Surface>;
}

export function Switch(props: any): JSX.Element {
  let element!: HTMLButtonElement;
  let live = true;
  const [p, rest] = splitProps(props, ["checked", "defaultChecked", "onChange", "onCheckedChange", "inputProps", "size", "sx", "class", "className"]);
  onMount(() => {
    const m = mount(() => new SwitchEngine(element, { onChange: (on: boolean) => {
      const event = new Event("change", { bubbles: true });
      Object.defineProperty(event, "target", { value: element });
      Object.defineProperty(event, "currentTarget", { value: element });
      p.onChange?.(event, on); p.onCheckedChange?.(on);
      queueMicrotask(() => { if (live && p.checked !== undefined) element.setAttribute("aria-checked", String(p.checked)); });
    } }));
    onCleanup(() => { live = false; m.dispose(); });
  });
  createEffect(() => { if (element && p.checked !== undefined) element.setAttribute("aria-checked", String(p.checked)); });
  return <Surface as="button" ref={(el: HTMLButtonElement) => { element = el; }} type="button" role="switch" aria-checked={p.checked ?? p.defaultChecked ?? false} {...rest} {...p.inputProps} class={cx("fui fui-switch switch", p.class, p.className)} sx={p.sx}><span class="switch__knob" /></Surface>;
}

interface Drawn { set(value: number): void; indeterminate(on: boolean): void; destroy(): void; }
function useProgress(element: () => HTMLElement, props: any) {
  let drawn: Drawn | undefined;
  const indeterminate = () => props.variant !== "determinate";
  onMount(() => {
    // Canvas is optional: retain an accessible CSS fallback on software-only hosts.
    if (!document.createElement("canvas").getContext("2d")) return;
    const m = mount(() => Progress.get(element()) as Drawn);
    const instance = m.instance as Drawn; drawn = instance;
    instance.set(props.value ?? 0); instance.indeterminate(indeterminate());
    onCleanup(() => { drawn = undefined; m.dispose(); });
  });
  createEffect(() => { const value = props.value ?? 0; const ind = indeterminate(); drawn?.set(value); drawn?.indeterminate(ind); });
}

export function LinearProgress(props: any): JSX.Element {
  let el!: HTMLDivElement;
  const [p, rest] = splitProps(props, ["variant", "value", "color", "sx", "class", "className"]);
  useProgress(() => el, p);
  return <Surface ref={(node: HTMLDivElement) => { el = node; }} {...rest} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.variant === "determinate" ? p.value ?? 0 : undefined}
    class={cx("fui fui-progress progress fabric-progress", p.class, p.className)} data-value={p.value ?? 0} data-indeterminate={p.variant !== "determinate" ? "" : undefined}
    style={{ "--fabric-progress-value": `${Math.min(100, Math.max(0, p.value ?? 0))}%` }} sx={[p.color === "error" ? { "--fill": "var(--fabric-danger)" } : p.color === "warning" ? { "--fill": "var(--fabric-warning, #a56a15)" } : undefined, p.sx]} />;
}

export function CircularProgress(props: any): JSX.Element {
  let el!: HTMLDivElement;
  const [p, rest] = splitProps(props, ["variant", "value", "color", "size", "thickness", "sx", "class", "className"]);
  useProgress(() => el, p);
  return <Surface ref={(node: HTMLDivElement) => { el = node; }} {...rest} role="progressbar" aria-label={rest["aria-label"] ?? "加载中"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.variant === "determinate" ? p.value ?? 0 : undefined} data-value={p.value ?? 0} data-indeterminate={p.variant !== "determinate" ? "" : undefined}
    class={cx("fui fui-progress progress-ring fabric-progress-ring", p.class, p.className)} style={{ "--s": length(p.size ?? 24), "--fill": p.color === "inherit" ? "currentColor" : "var(--fabric-text)" }} sx={p.sx} />;
}

export function Skeleton(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["variant", "shape", "width", "height", "animation", "sx", "class", "className"]);
  onMount(() => { if (p.animation !== false) onCleanup(startSkeleton()); });
  const shape = () => p.shape ?? (p.variant === "circular" ? "circle" : p.variant === "rectangular" || p.variant === "rounded" ? "block" : "line");
  return <Surface as="span" {...rest} aria-hidden="true" class={cx("fui fui-skeleton skeleton", `skeleton--${shape()}`, p.class, p.className)} style={{ "--w": length(p.width), "--h": length(p.height) }} sx={p.sx} />;
}
