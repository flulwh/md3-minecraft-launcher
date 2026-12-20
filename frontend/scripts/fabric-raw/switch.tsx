"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Switch as SwitchEngine } from "@/lib/fabricui/switch-engine";
import "./switch.css";

// each switch's engine, for its row to ask whether a press was a drag
const engines = new WeakMap<HTMLButtonElement, SwitchEngine>();

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type SwitchProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "defaultChecked"> & {
  /** On or off (controlled). Leave out to let the switch keep its own state. */
  checked?: boolean;
  /** The starting state when uncontrolled. */
  defaultChecked?: boolean;
  /** Called when it flips. */
  onCheckedChange?: (checked: boolean) => void;
};

/**
 * Switch. On is white, off is the raised grey. Pressing stretches the knob
 * toward where it's going; it slides over on a soft spring with a hair of
 * overshoot, and can be dragged, following the pointer 1:1, settling by
 * where it's let go. Space and Enter toggle it from the keyboard.
 */
export function Switch({ checked, defaultChecked = false, onCheckedChange, className, ...props }: SwitchProps) {
  const el = React.useRef<HTMLButtonElement>(null);
  const onChange = React.useRef(onCheckedChange);
  const controlled = React.useRef(checked);
  useIsoLayoutEffect(() => { onChange.current = onCheckedChange; controlled.current = checked; });

  useIsoLayoutEffect(() => {
    const m = mount(() => new SwitchEngine(el.current!, {
      onChange: on => {
        onChange.current?.(on);
        // controlled, and the parent didn't take the change (a confirm step, a failed save):
        // once React has had its say, the switch goes back to the value it was given
        setTimeout(() => {
          const want = controlled.current;
          if (want !== undefined && want !== on && el.current) el.current.setAttribute("aria-checked", String(want));
        });
      },
    }));
    engines.set(el.current!, m.instance);
    const e = el.current!;
    return () => { m.dispose(); engines.delete(e); };
  }, []);

  // controlled: follow the prop (the engine sets the attribute itself on a click)
  React.useEffect(() => {
    const e = el.current!;
    if (checked !== undefined && e.getAttribute("aria-checked") !== String(checked)) e.setAttribute("aria-checked", String(checked));
  }, [checked]);

  return (
    <button
      ref={el}
      type="button"
      role="switch"
      aria-checked={checked ?? defaultChecked}
      className={["fui fui-switch switch", className].filter(Boolean).join(" ")}
      {...props}
    >
      <span className="switch__knob" />
    </button>
  );
}

/**
 * A row (a setting's name and hint, say) that holds a Switch: clicking
 * anywhere on it toggles the switch, never the tail end of a press on the
 * switch itself.
 */
export function SwitchRow({ className, onClick, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-switch-row=""
      className={["fui fui-switch", className].filter(Boolean).join(" ")}
      onClick={e => {
        onClick?.(e);
        const sw = e.currentTarget.querySelector<HTMLButtonElement>(".switch");
        if (!sw || sw.contains(e.target as Node)) return;
        if (engines.get(sw)?.dragged) return;
        sw.click();
      }}
      {...props}
    />
  );
}
