import { For, Show, type JSX } from "solid-js";
import { cx } from "./core";

export interface TabItem<T extends string = string> {
  value: T;
  label: JSX.Element;
  icon?: JSX.Element;
  badge?: JSX.Element;
  disabled?: boolean;
}

export function Tabs<T extends string = string>(props: {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  variant?: "underline" | "pill";
  class?: string;
  actions?: JSX.Element;
}): JSX.Element {
  let list: HTMLDivElement | undefined;
  const move = (delta: number): void => {
    const enabled = props.items.filter((item) => !item.disabled);
    if (!enabled.length) return;
    const at = enabled.findIndex((item) => item.value === props.value);
    const next = enabled[(at + delta + enabled.length) % enabled.length]!;
    props.onChange(next.value);
    queueMicrotask(() => list?.querySelector<HTMLElement>(`[data-tab="${next.value}"]`)?.focus());
  };
  return (
    <div class={cx("fk-tabs", `fk-tabs--${props.variant ?? "underline"}`, props.class)}>
      <div
        ref={list}
        class="fk-tabs__list"
        role="tablist"
        aria-label={props.ariaLabel}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
          else if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
          else if (event.key === "Home") { event.preventDefault(); move(-props.items.length); }
          else if (event.key === "End") { event.preventDefault(); move(props.items.length); }
        }}
      >
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              role="tab"
              data-tab={item.value}
              class="fk-tabs__tab"
              aria-selected={props.value === item.value}
              tabIndex={props.value === item.value ? 0 : -1}
              disabled={item.disabled}
              onClick={() => props.onChange(item.value)}
            >
              <Show when={item.icon}><span class="fk-tabs__icon" aria-hidden="true">{item.icon}</span></Show>
              <span>{item.label}</span>
              <Show when={item.badge}><span class="fk-tabs__badge">{item.badge}</span></Show>
            </button>
          )}
        </For>
      </div>
      <Show when={props.actions}><div class="fk-tabs__actions">{props.actions}</div></Show>
    </div>
  );
}
