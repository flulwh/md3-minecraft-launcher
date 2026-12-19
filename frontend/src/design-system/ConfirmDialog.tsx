import { Show, createEffect, onCleanup, onMount } from "solid-js";
import type { JSX } from "solid-js";
import { AetherButton } from "./components/AetherButton";
import "./confirm-dialog.css";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: JSX.Element;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  let cancelRef: HTMLButtonElement | undefined;
  let confirmRef: HTMLButtonElement | undefined;
  let previousFocus: HTMLElement | null = null;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && props.open) {
      if (props.loading) event.preventDefault();
      else props.onClose();
    }
  };

  createEffect(() => {
    if (!props.open) return;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    onCleanup(() => {
      if (previousFocus?.isConnected) previousFocus.focus();
    });
    const target = props.danger ? cancelRef : confirmRef;
    queueMicrotask(() => target?.focus());
  });

  onMount(() => {
    document.addEventListener("keydown", onKeyDown);
    onCleanup(() => document.removeEventListener("keydown", onKeyDown));
  });

  return (
    <Show when={props.open}>
      <div class="aether-dialog-overlay" onClick={() => { if (!props.loading) props.onClose(); }} />
      <div class="aether-dialog" role="dialog" aria-modal="true" aria-label={props.title}
        aria-describedby={props.message ? "aether-dialog-description" : undefined}>
        <div class="aether-dialog-title">{props.title}</div>
        <Show when={props.message}>
          <div id="aether-dialog-description" class="aether-dialog-description">{props.message}</div>
        </Show>
        <div class="aether-dialog-actions">
          <AetherButton ref={cancelRef} onClick={() => props.onClose()} disabled={props.loading}>{props.cancelText ?? "取消"}</AetherButton>
          <AetherButton ref={confirmRef} tone={props.danger ? "danger" : "primary"} onClick={() => props.onConfirm()} loading={props.loading}>{props.confirmText ?? "确认"}</AetherButton>
        </div>
      </div>
    </Show>
  );
}
