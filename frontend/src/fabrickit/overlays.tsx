import {
  createEffect, createSignal, createUniqueId, For, onCleanup, onMount, Show, type JSX,
} from "solid-js";
import { Portal } from "solid-js/web";
import { AppIcon } from "../design-system/AppIcon";
import { createOverlayPresence } from "../fluid/dialogIsland";
import { toastMotion } from "../fluid/islandToast";
import { toastStore, type ToastItem } from "../stores/toastStore";
import { Button, cx, IconButton } from "./core";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: JSX.Element;
  description?: JSX.Element;
  children?: JSX.Element;
  actions?: JSX.Element;
  icon?: JSX.Element;
  size?: "sm" | "md" | "lg";
  dismissible?: boolean;
  class?: string;
  /** Prevent closing while a mutation is in flight. */
  busy?: boolean;
}

/**
 * A Fabric Kit modal: a quiet card floating over a soft scrim. Focus is moved
 * into the panel, Tab stays inside, Escape and the backdrop close it, and focus
 * returns to whatever opened it.
 */
export function Dialog(props: DialogProps): JSX.Element {
  const id = createUniqueId();
  const presence = createOverlayPresence(() => props.open);
  let panel: HTMLDivElement | undefined;
  let previous: HTMLElement | null = null;

  const close = (): void => {
    if (!props.busy) props.onClose();
  };

  createEffect(() => {
    if (!props.open) return;
    previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    queueMicrotask(() => {
      const target = panel?.querySelector<HTMLElement>("[data-autofocus]")
        ?? panel?.querySelector<HTMLElement>("button, input, select, textarea, [href]");
      target?.focus();
    });
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = [...panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((element) => element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    });
  });

  return (
    <Portal>
      <Show when={presence.visible()}>
        <div ref={presence.ref} class="fk-modal-layer" inert={!props.open} aria-hidden={!props.open || undefined} data-size={props.size ?? "md"}>
          <div
            class="fk-modal-layer__scrim"
            aria-hidden="true"
            onClick={() => { if (props.dismissible !== false) close(); }}
          />
          <div
            ref={panel}
            class={cx("fk-dialog", props.class)}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${id}-title`}
            aria-describedby={props.description ? `${id}-desc` : undefined}
          >
            <header class="fk-dialog__head">
              <Show when={props.icon}>
                <span class="fk-dialog__icon" aria-hidden="true">{props.icon}</span>
              </Show>
              <div class="fk-dialog__heading">
                <h2 id={`${id}-title`}>{props.title}</h2>
                <Show when={props.description}><p id={`${id}-desc`}>{props.description}</p></Show>
              </div>
              <IconButton
                label="关闭"
                size="sm"
                class="fk-dialog__close"
                onClick={close}
                disabled={props.busy}
              >
                <AppIcon name="close" size={17} />
              </IconButton>
            </header>
            <Show when={props.children}>
              <div class="fk-dialog__body">{props.children}</div>
            </Show>
            <Show when={props.actions}>
              <footer class="fk-dialog__actions">{props.actions}</footer>
            </Show>
          </div>
        </div>
      </Show>
    </Portal>
  );
}

export function Confirm(props: {
  open: boolean;
  title: JSX.Element;
  message?: JSX.Element;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element {
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title={props.title}
      description={props.message}
      size="sm"
      busy={props.loading}
      icon={<AppIcon name={props.danger ? "warning" : "info"} size={20} />}
      actions={
        <>
          <Button variant="ghost" onClick={() => props.onClose()} disabled={props.loading} data-autofocus={props.danger ? "" : undefined}>
            {props.cancelText ?? "取消"}
          </Button>
          <Button
            variant={props.danger ? "danger" : "primary"}
            onClick={() => props.onConfirm()}
            loading={props.loading}
            data-autofocus={props.danger ? undefined : ""}
          >
            {props.confirmText ?? "确认"}
          </Button>
        </>
      }
    />
  );
}

/** A small hover/focus label. No portal: the CSS bubble follows its trigger. */
export function Tip(props: { label: JSX.Element; children: JSX.Element; side?: "top" | "bottom" | "right"; class?: string }): JSX.Element {
  return (
    <span class={cx("fk-tip", props.side === "bottom" && "fk-tip--bottom", props.side === "right" && "fk-tip--right", props.class)}>
      {props.children}
      <span class="fk-tip__bubble" role="tooltip">{props.label}</span>
    </span>
  );
}

export interface MenuProps {
  open: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  children: JSX.Element;
  align?: "start" | "end";
  label?: string;
}

export function Menu(props: MenuProps): JSX.Element {
  const presence = createOverlayPresence(() => props.open);
  const [rect, setRect] = createSignal<{ top: number; left: number; width: number } | null>(null);
  let panel: HTMLDivElement | undefined;

  const place = (): void => {
    const anchor = props.anchor;
    if (!anchor) return;
    const box = anchor.getBoundingClientRect();
    const width = Math.max(panel?.offsetWidth ?? 196, 196);
    const height = panel?.offsetHeight ?? 180;
    const below = window.innerHeight - box.bottom;
    const top = below < height + 12 ? Math.max(8, box.top - height - 6) : box.bottom + 6;
    const left = props.align === "end" ? box.right - width : box.left;
    setRect({ top, left: Math.min(Math.max(8, left), window.innerWidth - width - 8), width });
  };

  createEffect(() => {
    if (!props.open) return;
    place();
    queueMicrotask(() => panel?.querySelector<HTMLElement>("[role=menuitem]")?.focus());
    const onPointer = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (panel?.contains(target) || props.anchor?.contains(target)) return;
      props.onClose();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") { event.preventDefault(); props.onClose(); props.anchor?.focus(); }
    };
    const onScroll = (): void => props.onClose();
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    onCleanup(() => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    });
  });

  return (
    <Portal>
      <Show when={presence.visible() && rect()}>
        <div
          ref={el => { panel = el; presence.ref(el); }}
          inert={!props.open}
          aria-hidden={!props.open || undefined}
          class="fk-menu"
          role="menu"
          aria-label={props.label}
          style={{ top: `${rect()!.top}px`, left: `${rect()!.left}px`, "min-width": `${rect()!.width}px` }}
          onKeyDown={(event) => {
            const items = [...(panel?.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])") ?? [])];
            const at = items.indexOf(document.activeElement as HTMLElement);
            if (event.key === "ArrowDown") { event.preventDefault(); items[(at + 1) % items.length]?.focus(); }
            if (event.key === "ArrowUp") { event.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
          }}
        >
          {props.children}
        </div>
      </Show>
    </Portal>
  );
}

export function MenuItem(props: {
  onSelect?: () => void;
  onClick?: () => void;
  icon?: JSX.Element;
  children: JSX.Element;
  danger?: boolean;
  disabled?: boolean;
  active?: boolean;
  hint?: JSX.Element;
}): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      class={cx("fk-menu__item", props.danger && "is-danger", props.active && "is-active")}
      aria-checked={props.active}
      disabled={props.disabled}
      onClick={() => (props.onSelect ?? props.onClick)?.()}
    >
      <Show when={props.icon}><span class="fk-menu__icon" aria-hidden="true">{props.icon}</span></Show>
      <span class="fk-menu__label">{props.children}</span>
      <Show when={props.hint}><span class="fk-menu__hint">{props.hint}</span></Show>
    </button>
  );
}

export function MenuSeparator(): JSX.Element {
  return <div class="fk-menu__separator" role="separator" />;
}

const TOAST_ICON = {
  success: "check_circle",
  error: "error",
  warning: "warning",
  info: "info",
} as const;

function ToastCard(props: { item: ToastItem }): JSX.Element {
  let node!: HTMLDivElement;
  let animation: Animation | undefined;
  let closing = false;
  const dismiss = () => {
    if (closing) return;
    closing = true;
    animation?.cancel();
    animation = toastMotion(node, true);
    const remove = () => { if (node.isConnected) toastStore.getState().dismiss(props.item.id); };
    if (animation) animation.finished.then(remove, remove);
    else remove();
  };
  onMount(() => {
    animation = toastMotion(node);
    const timer = window.setTimeout(dismiss, 5200);
    onCleanup(() => {
      window.clearTimeout(timer);
      animation?.cancel();
    });
  });
  return (
    <div ref={node} class="fk-toast" data-kind={props.item.severity} role={props.item.severity === "error" ? "alert" : "status"}>
      <span class="fk-toast__icon" aria-hidden="true">
        <AppIcon name={TOAST_ICON[props.item.severity] ?? "info"} size={18} />
      </span>
      <span class="fk-toast__text">{props.item.message}</span>
      <button type="button" class="fk-toast__close" aria-label="关闭通知" onClick={dismiss}>
        <AppIcon name="close" size={14} />
      </button>
    </div>
  );
}

export function Toaster(): JSX.Element {
  const toasts = toastStore((state) => state.toasts);
  return (
    <Portal>
      <div class="fk-toaster" aria-live="polite" aria-label="通知">
        <For each={toasts()}>{(item) => <ToastCard item={item} />}</For>
      </div>
    </Portal>
  );
}
