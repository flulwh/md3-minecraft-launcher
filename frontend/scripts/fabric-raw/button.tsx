import * as React from "react";
import "./button.css";

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary: the one main action · ghost: secondary · soft: small inline actions · danger: destructive */
  variant?: "primary" | "ghost" | "soft" | "danger";
  /** sm 28px (inside rows) · md 34px (inside panels) · lg 38px (on the page) */
  size?: "sm" | "md" | "lg";
};

/**
 * Button. Squeezes a little when pressed; shows Fabric Kit's focus ring for
 * the keyboard. Put an icon (an <svg>) before or after the label.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", className, type = "button", ...props },
  ref,
) {
  const cls = ["fui-btn", `fui-btn--${variant}`, size !== "md" && `fui-btn--${size}`, className].filter(Boolean).join(" ");
  return <button ref={ref} type={type} className={cls} {...props} />;
});
