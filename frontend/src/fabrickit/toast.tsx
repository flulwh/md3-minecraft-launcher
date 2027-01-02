import { For, onCleanup, onMount, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { toastMotion } from "../fluid/islandToast";
import { toastStore, type ToastItem } from "../stores/toastStore";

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

export function ToastList(): JSX.Element {
  const toasts = toastStore((state) => state.toasts);
  return <For each={toasts()}>{(item) => <ToastCard item={item} />}</For>;
}
