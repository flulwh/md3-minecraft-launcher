import { For, Show, createSignal, splitProps, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { A } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";

export const cx = (...parts: Array<string | false | null | undefined>): string =>
  parts.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "ghost" | "soft" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps
  extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: JSX.Element;
  trailing?: JSX.Element;
  loading?: boolean;
  fullWidth?: boolean;
  href?: string;
  type?: "button" | "submit" | "reset";
  children?: JSX.Element;
}

/** Fabric Kit button: one primary action per view, quiet secondary actions. */
export function Button(props: ButtonProps): JSX.Element {
  const [p, rest] = splitProps(props, [
    "variant", "size", "icon", "trailing", "loading", "fullWidth", "href", "type",
    "class", "children", "disabled",
  ]);
  const variant = () => p.variant ?? "soft";
  const classes = () => cx(
    "fui fui-btn fk-btn",
    `fui-btn--${variant()}`,
    p.size && p.size !== "md" && `fui-btn--${p.size}`,
    p.fullWidth && "fk-btn--full",
    p.loading && "fk-btn--loading",
    variant() === "link" && "fk-btn--link",
    p.class,
  );
  const content = (
    <>
      <Show when={p.loading}>
        <span class="fk-btn__spinner" aria-hidden="true" />
      </Show>
      <Show when={!p.loading && p.icon}>
        <span class="fk-btn__icon" aria-hidden="true">{p.icon}</span>
      </Show>
      <span class="fk-btn__label">{p.children}</span>
      <Show when={p.trailing}>
        <span class="fk-btn__icon fk-btn__icon--trailing" aria-hidden="true">{p.trailing}</span>
      </Show>
    </>
  );
  if (p.href && !p.disabled) {
    const [linkProps, linkRest] = splitProps(rest as Record<string, unknown>, ["onClick"]);
    return (
      <A
        href={p.href}
        class={classes()}
        aria-busy={p.loading ? "true" : undefined}
        {...(linkRest as Record<string, unknown>)}
        onClick={linkProps.onClick as JSX.EventHandler<HTMLAnchorElement, MouseEvent>}
      >
        {content}
      </A>
    );
  }
  return (
    <button
      {...rest}
      type={p.type ?? "button"}
      class={classes()}
      disabled={p.disabled || p.loading}
      aria-busy={p.loading ? "true" : undefined}
    >
      {content}
    </button>
  );
}

export interface IconButtonProps
  extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "children"> {
  label: string;
  size?: "sm" | "md" | "lg";
  tone?: "neutral" | "danger";
  solid?: boolean;
  children?: JSX.Element;
  href?: string;
}

export function IconButton(props: IconButtonProps): JSX.Element {
  const [p, rest] = splitProps(props, ["label", "size", "tone", "solid", "class", "children", "href"]);
  const classes = () => cx(
    "fk-icon-btn fui",
    p.size === "sm" && "fk-icon-btn--sm",
    p.size === "lg" && "fk-icon-btn--lg",
    p.tone === "danger" && "fk-icon-btn--danger",
    p.solid && "fk-icon-btn--solid",
    p.class,
  );
  return (
    <Show when={p.href} fallback={
      <button {...rest} type="button" class={classes()} aria-label={p.label} title={p.label}>
        {p.children}
      </button>
    }>
      <A {...(rest as Record<string, unknown>)} href={p.href as string} class={classes()} aria-label={p.label} title={p.label}>
        {p.children}
      </A>
    </Show>
  );
}

export type BadgeTone = "neutral" | "solid" | "accent" | "success" | "warning" | "danger" | "outline";

export function Badge(props: {
  children?: JSX.Element;
  tone?: BadgeTone;
  size?: "sm" | "md";
  dot?: boolean;
  busy?: boolean;
  icon?: JSX.Element;
  class?: string;
  title?: string;
}): JSX.Element {
  return (
    <span
      class={cx(
        "fui fui-badge badge fk-badge",
        props.tone && props.tone !== "neutral" && `badge--${props.tone}`,
        props.size === "sm" && "badge--sm",
        (props.dot || props.busy) && "badge--dot",
        props.busy && "badge--busy",
        props.class,
      )}
      title={props.title}
    >
      <Show when={props.icon}><span class="fk-badge__icon" aria-hidden="true">{props.icon}</span></Show>
      {props.children}
    </span>
  );
}

export interface CardProps extends JSX.HTMLAttributes<HTMLElement> {
  as?: keyof JSX.IntrinsicElements;
  href?: string;
  interactive?: boolean;
  tone?: "panel" | "plain" | "inset" | "accent";
  padded?: boolean;
}

export function Card(props: CardProps): JSX.Element {
  const [p, rest] = splitProps(props, ["as", "href", "interactive", "tone", "padded", "class", "children"]);
  const classes = () => cx(
    "fk-card",
    p.tone && p.tone !== "panel" && `fk-card--${p.tone}`,
    p.padded && "fk-card--padded",
    (p.interactive || p.href) && "fk-card--interactive",
    p.class,
  );
  if (p.href) {
    return <A {...(rest as Record<string, unknown>)} href={p.href} class={classes()}>{p.children}</A>;
  }
  return <Dynamic component={p.as ?? "section"} {...rest} class={classes()}>{p.children}</Dynamic>;
}

export function PageHeader(props: {
  eyebrow?: JSX.Element;
  title: JSX.Element;
  description?: JSX.Element;
  actions?: JSX.Element;
  meta?: JSX.Element;
}): JSX.Element {
  return (
    <header class="fk-page-head">
      <div class="fk-page-head__text">
        <Show when={props.eyebrow}><div class="fk-eyebrow">{props.eyebrow}</div></Show>
        <h1 class="fk-page-title">{props.title}</h1>
        <Show when={props.description}><p class="fk-page-desc">{props.description}</p></Show>
        <Show when={props.meta}><div class="fk-page-meta">{props.meta}</div></Show>
      </div>
      <Show when={props.actions}><div class="fk-page-actions">{props.actions}</div></Show>
    </header>
  );
}

export function SectionTitle(props: {
  title: JSX.Element;
  hint?: JSX.Element;
  icon?: JSX.Element;
  actions?: JSX.Element;
  class?: string;
}): JSX.Element {
  return (
    <div class={cx("fk-section-title", props.class)}>
      <Show when={props.icon}><span class="fk-section-title__icon" aria-hidden="true">{props.icon}</span></Show>
      <h2>{props.title}</h2>
      <Show when={props.hint}><span class="fk-section-title__hint">{props.hint}</span></Show>
      <Show when={props.actions}><div class="fk-section-title__actions">{props.actions}</div></Show>
    </div>
  );
}

export function Divider(props: { class?: string; vertical?: boolean }): JSX.Element {
  return <span class={cx("fk-divider", props.vertical && "fk-divider--v", props.class)} aria-hidden="true" />;
}

export function Kbd(props: { children: JSX.Element }): JSX.Element {
  return <kbd class="fk-kbd">{props.children}</kbd>;
}

export function Avatar(props: {
  name: string;
  /** Optional remote avatar image (e.g. LittleSkin head). Falls back to initials. */
  src?: string;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "accent" | "neutral" | "skin";
  class?: string;
}): JSX.Element {
  const [failedSrc, setFailedSrc] = createSignal<string | null>(null);
  const showImage = () => Boolean(props.src) && failedSrc() !== props.src;
  const initials = () => {
    const name = props.name.trim();
    if (!name) return "?";
    const chars = [...name];
    const latin = chars.filter((char) => /[a-zA-Z0-9]/.test(char));
    return (latin.length >= 2 ? latin.slice(0, 2) : chars.slice(0, 2)).join("").toUpperCase();
  };
  const hue = () => {
    let hash = 0;
    for (const char of props.name) hash = (hash * 31 + char.codePointAt(0)!) % 360;
    return hash;
  };
  return (
    <span
      class={cx("fk-avatar", `fk-avatar--${props.size ?? "md"}`, `fk-avatar--${props.tone ?? "skin"}`, props.class)}
      style={props.tone === "skin" ? { "--fg-avatar-hue": String(hue()) } : undefined}
      aria-hidden="true"
    >
      <Show when={showImage()} fallback={<span>{initials()}</span>}>
        <img
          class="fk-avatar__img"
          src={props.src}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(props.src ?? null)}
        />
      </Show>
    </span>
  );
}

export function Spinner(props: { size?: number; class?: string; label?: string }): JSX.Element {
  return (
    <span class={cx("fk-spinner", props.class)} style={{ "--spinner-size": `${props.size ?? 16}px` }} role={props.label ? "status" : undefined} aria-label={props.label}>
      <AppIcon name="progress_activity" size={props.size ?? 16} />
    </span>
  );
}

export function ProgressBar(props: {
  value?: number | null;
  tone?: "ink" | "accent" | "success" | "danger" | "warning";
  size?: "sm" | "md" | "lg";
  indeterminate?: boolean;
  label?: string;
  class?: string;
}): JSX.Element {
  const clamped = () => Math.max(0, Math.min(100, Number(props.value ?? 0)));
  return (
    <div
      class={cx("fk-progress", `fk-progress--${props.size ?? "md"}`, `fk-progress--${props.tone ?? "ink"}`, props.class)}
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={props.indeterminate ? undefined : clamped()}
      data-indeterminate={props.indeterminate ? "" : undefined}
    >
      <span class="fk-progress__fill" style={{ transform: props.indeterminate ? undefined : `scaleX(${clamped() / 100})` }} />
    </div>
  );
}

export function Skeleton(props: {
  width?: string | number;
  height?: string | number;
  radius?: string | number;
  class?: string;
}): JSX.Element {
  return (
    <span
      class={cx("fk-skeleton", props.class)}
      aria-hidden="true"
      style={{
        width: typeof props.width === "number" ? `${props.width}px` : props.width,
        height: typeof props.height === "number" ? `${props.height}px` : props.height,
        "border-radius": typeof props.radius === "number" ? `${props.radius}px` : props.radius,
      }}
    />
  );
}

export function EmptyState(props: {
  icon?: JSX.Element;
  title: JSX.Element;
  description?: JSX.Element;
  action?: JSX.Element;
  compact?: boolean;
}): JSX.Element {
  return (
    <div class={cx("fk-empty", props.compact && "fk-empty--compact")} role="status">
      <div class="fk-empty__mark" aria-hidden="true">{props.icon ?? <AppIcon name="inbox" size={26} />}</div>
      <h3>{props.title}</h3>
      <Show when={props.description}><p>{props.description}</p></Show>
      <Show when={props.action}><div class="fk-empty__action">{props.action}</div></Show>
    </div>
  );
}

export function ErrorState(props: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}): JSX.Element {
  const message = () => (props.error instanceof Error ? props.error.message : String(props.error));
  return (
    <div class="fk-error" role="alert">
      <div class="fk-error__mark" aria-hidden="true"><AppIcon name="error" size={22} /></div>
      <div class="fk-error__text">
        <strong>{props.title ?? "无法载入内容"}</strong>
        <p>{message()}</p>
      </div>
      <Show when={props.onRetry}>
        <Button size="sm" variant="ghost" icon={<AppIcon name="sync" size={15} />} onClick={() => props.onRetry?.()}>
          重试
        </Button>
      </Show>
    </div>
  );
}

export function Stat(props: {
  label: string;
  value: JSX.Element;
  hint?: JSX.Element;
  tone?: "default" | "accent" | "success" | "danger" | "warning";
}): JSX.Element {
  return (
    <div class={cx("fk-stat", props.tone && props.tone !== "default" && `fk-stat--${props.tone}`)}>
      <dt>{props.label}</dt>
      <dd>{props.value}</dd>
      <Show when={props.hint}><span class="fk-stat__hint">{props.hint}</span></Show>
    </div>
  );
}

export function Loadable(props: { loading: boolean; skeleton?: JSX.Element; children: JSX.Element }): JSX.Element {
  return (
    <Show when={!props.loading} fallback={props.skeleton ?? <div class="fk-skeleton-stack"><Skeleton height={54} /><Skeleton height={40} /><Skeleton height={40} width="72%" /></div>}>
      {props.children}
    </Show>
  );
}

/** A quiet labelled value used inside cards and side panels. */
export function FieldValue(props: { label: JSX.Element; value: JSX.Element; hint?: JSX.Element }): JSX.Element {
  return (
    <div class="fk-field-value">
      <span class="fk-field-value__label">{props.label}</span>
      <span class="fk-field-value__value">{props.value}</span>
      <Show when={props.hint}><span class="fk-field-value__hint">{props.hint}</span></Show>
    </div>
  );
}

/** Renders a list of values as quiet inline chips without button semantics. */
export function TagList(props: { tags: string[]; prefix?: JSX.Element; max?: number }): JSX.Element {
  const shown = () => props.tags.slice(0, props.max ?? 3);
  return (
    <span class="fk-taglist">
      <Show when={props.prefix}>{props.prefix}</Show>
      <For each={shown()}>{(tag) => <span class="fk-tag">{tag}</span>}</For>
      <Show when={props.tags.length > (props.max ?? 3)}>
        <span class="fk-tag fk-tag--more">+{props.tags.length - (props.max ?? 3)}</span>
      </Show>
    </span>
  );
}
