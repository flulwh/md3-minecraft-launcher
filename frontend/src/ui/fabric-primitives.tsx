import { createEffect, createSignal, Show, splitProps, type JSX } from "solid-js";
import { FabricSurface } from "./fabric-sx";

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

/** Solid owns the official Fabric switch.css state attributes; no canvas engine is mounted. */
export function Switch(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["checked", "defaultChecked", "onChange", "onCheckedChange", "inputProps", "size", "sx", "class", "className"]);
  const [internal, setInternal] = createSignal(Boolean(p.defaultChecked));
  const [pressed, setPressed] = createSignal(false);
  const checked = () => p.checked !== undefined ? Boolean(p.checked) : internal();
  createEffect(() => { if (p.checked !== undefined) setInternal(Boolean(p.checked)); });
  const commit = (event: Event) => {
    if (rest.disabled) return;
    const next = !checked();
    if (p.checked === undefined) setInternal(next);
    p.onChange?.(event, next);
    p.onCheckedChange?.(next);
  };
  return <Surface as="button" type="button" role="switch"
    {...rest} {...p.inputProps}
    aria-checked={checked()} data-pressed={pressed() ? "" : undefined} disabled={rest.disabled}
    class={cx("fui fui-switch switch", p.class, p.className)} sx={p.sx}
    onPointerDown={(event: PointerEvent) => { if (!rest.disabled) setPressed(true); p.inputProps?.onPointerDown?.(event); }}
    onPointerUp={(event: PointerEvent) => { setPressed(false); p.inputProps?.onPointerUp?.(event); }}
    onPointerCancel={(event: PointerEvent) => { setPressed(false); p.inputProps?.onPointerCancel?.(event); }}
    onBlur={(event: FocusEvent) => { setPressed(false); p.inputProps?.onBlur?.(event); }}
    onClick={(event: MouseEvent) => { commit(event); p.inputProps?.onClick?.(event); }}
    onKeyDown={(event: KeyboardEvent) => { if (event.key === " " || event.key === "Enter") { event.preventDefault(); } p.inputProps?.onKeyDown?.(event); }}>
    <span class="switch__knob" /></Surface>;
}

export function LinearProgress(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["variant", "value", "color", "sx", "class", "className"]);
  const value = () => Math.min(100, Math.max(0, Number(p.value ?? 0)));
  return <Surface {...rest} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.variant === "determinate" ? value() : undefined}
    class={cx("fui fui-progress progress fabric-progress", p.class, p.className)} data-value={value()} data-indeterminate={p.variant !== "determinate" ? "" : undefined}
    style={{ "--fabric-progress-value": `${value()}%` }} sx={sxList(p.color === "error" ? { "--fill": "var(--fabric-danger)" } : p.color === "warning" ? { "--fill": "var(--fabric-warning, #a56a15)" } : undefined, p.sx)} />;
}

export function CircularProgress(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["variant", "value", "color", "size", "thickness", "sx", "class", "className"]);
  const value = () => Math.min(100, Math.max(0, Number(p.value ?? 0)));
  return <Surface {...rest} role="progressbar" aria-label={rest["aria-label"] ?? "加载中"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.variant === "determinate" ? value() : undefined} data-value={value()} data-indeterminate={p.variant !== "determinate" ? "" : undefined}
    class={cx("fui fui-progress progress-ring fabric-progress-ring", p.class, p.className)} style={{ "--s": length(p.size ?? 24), "--fill": p.color === "inherit" ? "currentColor" : "var(--fabric-text)" }} sx={p.sx} />;
}

export function Skeleton(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["variant", "shape", "width", "height", "animation", "sx", "class", "className"]);
  const shape = () => p.shape ?? (p.variant === "circular" ? "circle" : p.variant === "rectangular" || p.variant === "rounded" ? "block" : "line");
  return <Surface as="span" {...rest} aria-hidden="true" data-static={p.animation === false ? "" : undefined} class={cx("fui fui-skeleton skeleton fabric-skeleton", `skeleton--${shape()}`, p.class, p.className)} style={{ "--w": length(p.width), "--h": length(p.height) }} sx={p.sx} />;
}
