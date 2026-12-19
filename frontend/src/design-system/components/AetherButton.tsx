import type { JSX } from "solid-js";
import { splitProps } from "solid-js";
import "./aether.css";

type ButtonTone = "primary" | "neutral" | "danger";
export interface AetherButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ButtonTone;
  loading?: boolean;
}

/** A native button, with no business logic or implicit form submission. */
export function AetherButton(props: AetherButtonProps) {
  const [local, others] = splitProps(props, ["tone", "loading", "disabled", "type", "class", "children"]);
  return (
    <button {...others} type={local.type ?? "button"} disabled={local.disabled || local.loading}
      aria-busy={local.loading || undefined}
      class={`aether-button aether-button--${local.tone ?? "neutral"} ${local.class ?? ""}`}>
      {local.loading && <span class="aether-spinner" aria-hidden="true" />}
      {local.children}
    </button>
  );
}
