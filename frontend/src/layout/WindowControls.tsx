import { createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";

function WindowButton(props: { icon: string; label: string; danger?: boolean; onClick: () => void }): JSX.Element {
  return (
    <button type="button" data-danger={props.danger ? "" : undefined} aria-label={props.label} title={props.label} onClick={() => props.onClick()}>
      <AppIcon name={props.icon} size={14} />
    </button>
  );
}

/** Floating window controls plus an invisible drag strip. Electron only. */
export function WindowControls(): JSX.Element {
  const ext = window.launcher;
  if (!ext) return null;
  const [maximized, setMaximized] = createSignal(false);
  onMount(() => {
    let disposed = false;
    void ext.isMaximized().then((value) => { if (!disposed) setMaximized(value); });
    const off = ext.onMaximizedChange((value) => setMaximized(value));
    onCleanup(() => { disposed = true; off(); });
  });
  return (
    <>
      <div class="dusk-drag" aria-hidden="true" />
      <div class="lq lq-card dusk-window" role="group" aria-label="窗口控制">
        <WindowButton icon="remove" label="最小化" onClick={() => void ext.minimize()} />
        <Show when={maximized()} fallback={<WindowButton icon="crop_square" label="最大化" onClick={() => void ext.maximizeToggle()} />}>
          <WindowButton icon="filter_none" label="还原" onClick={() => void ext.maximizeToggle()} />
        </Show>
        <WindowButton icon="close" label="关闭" danger onClick={() => void ext.close()} />
      </div>
    </>
  );
}
