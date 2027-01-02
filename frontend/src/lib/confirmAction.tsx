import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { Confirm } from "../fabrickit";
import { motionDuration } from "../fluid/prefs";

export interface ConfirmActionOptions {
  title: string;
  message: string;
  confirmText: string;
}

/** Promise form of the shared `Confirm` dialog for imperative callers. */
export function confirmAction(options: ConfirmActionOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const [open, setOpen] = createSignal(false);
    let settled = false;
    const settle = (accepted: boolean): void => {
      if (settled) return;
      settled = true;
      setOpen(false);
      // Let the dialog run its cleanup and exit animation before disposal.
      window.setTimeout(() => {
        dispose();
        host.remove();
      }, Math.max(300, motionDuration(160) + 200));
      resolve(accepted);
    };
    const dispose = render(() => (
      <Confirm
        open={open()}
        title={options.title}
        message={options.message}
        confirmText={options.confirmText}
        danger
        onConfirm={() => settle(true)}
        onClose={() => settle(false)}
      />
    ), host);
    setOpen(true);
  });
}
