import type { ButtonHTMLAttributes } from "react";
import { forwardRef } from "react";
import "./aether.css";

type ButtonTone = "primary" | "neutral" | "danger";
export interface AetherButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ButtonTone;
  loading?: boolean;
}

/** A native button, with no business logic or implicit form submission. */
export const AetherButton = forwardRef<HTMLButtonElement, AetherButtonProps>(function AetherButton(
  { tone = "neutral", loading = false, disabled, type = "button", className = "", children, ...props }, ref,
) {
  return (
    <button {...props} ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined}
      className={`aether-button aether-button--${tone} ${className}`}>
      {loading && <span className="aether-spinner" aria-hidden="true" />}
      {children}
    </button>
  );
});
