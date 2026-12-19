import * as Dialog from "@radix-ui/react-dialog";
import { useRef } from "react";
import { AetherButton } from "./components/AetherButton";
import "./confirm-dialog.css";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open, title, message, confirmText = "确认", cancelText = "取消",
  danger = false, loading = false, onConfirm, onClose,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen) => { if (!nextOpen && !loading) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="aether-dialog-overlay" />
        <Dialog.Content
          className="aether-dialog"
          {...(!message ? { "aria-describedby": undefined } : {})}
          onOpenAutoFocus={(event) => {
            previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            event.preventDefault();
            (danger ? cancelRef : confirmRef).current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            if (previousFocus.current?.isConnected) {
              event.preventDefault();
              previousFocus.current.focus();
            }
          }}
          onEscapeKeyDown={(event) => { if (loading) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (loading) event.preventDefault(); }}
        >
          <Dialog.Title className="aether-dialog-title">{title}</Dialog.Title>
          {message && <Dialog.Description asChild><div className="aether-dialog-description">{message}</div></Dialog.Description>}
          <div className="aether-dialog-actions">
            <AetherButton ref={cancelRef} onClick={onClose} disabled={loading}>{cancelText}</AetherButton>
            <AetherButton ref={confirmRef} tone={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading}>{confirmText}</AetherButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
