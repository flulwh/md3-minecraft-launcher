"use client";

import * as React from "react";
import "./checkbox.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type CheckboxProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "size"> & {
  /** Called when it's checked or unchecked. */
  onCheckedChange?: (checked: boolean) => void;
  /** "some of these": a dash instead of the tick */
  indeterminate?: boolean;
  /** a round one, for pills */
  round?: boolean;
  /** 22px (default) or 18px, for dense lists and tables */
  size?: "md" | "sm";
};

/**
 * Checkbox. Ink spreads from the centre inside the box, then the tick draws
 * itself in; unchecking draws it back. Pure CSS transitions on a native
 * checkbox, so it reverses smoothly from wherever it is, and Space, labels
 * and forms just work. Put it in a <label> with its text.
 */
export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { onCheckedChange, onChange, indeterminate = false, round = false, size = "md", className, style, ...props },
  ref,
) {
  const input = React.useRef<HTMLInputElement>(null);
  React.useImperativeHandle(ref, () => input.current!);
  useIsoLayoutEffect(() => { input.current!.indeterminate = indeterminate; }, [indeterminate]);
  return (
    <span className={["fui fui-checkbox gc", round && "gc--round", size === "sm" && "gc--sm", className].filter(Boolean).join(" ")} style={style}>
      <input
        ref={input}
        className="gc__input"
        type="checkbox"
        onChange={e => { onChange?.(e); onCheckedChange?.(e.currentTarget.checked); }}
        {...props}
      />
      <span className="gc__box"><span className="gc__ink" /></span>
      <svg className="gc__tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength={1} d="M5 14L8.5 17.5L19 6.5" /></svg>
      <span className="gc__dash" />
    </span>
  );
});
