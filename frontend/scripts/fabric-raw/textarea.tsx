"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { TextareaGrip } from "@/lib/fabricui/textarea-grip";
// the shared field's styles (Input's): the box, the label, hint and error
import "./input.css";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/**
 * Auto-grow: on each change the box eases from its current height to the
 * height its text needs (up to its max-height, then it scrolls).
 */
function grow(t: HTMLTextAreaElement, animate = true) {
  const from = t.offsetHeight;
  t.style.transition = "none";
  t.style.height = "auto";
  const to = Math.min(t.scrollHeight, parseFloat(getComputedStyle(t).maxHeight) || Infinity);
  t.style.height = from + "px";
  void t.offsetHeight;                // commit the start
  t.style.transition = animate ? "" : "none";
  t.style.height = to + "px";
}

/** Count: "120 / 160", brighter in the last 10%, red (and invalid) past the limit. */
function count(t: HTMLTextAreaElement, max: number) {
  const out = document.getElementById(t.getAttribute("aria-describedby") || "");
  const n = [...t.value].length;
  if (out) {
    out.textContent = `${n} / ${max}`;
    out.toggleAttribute("data-near", n >= max * 0.9 && n <= max);
    out.toggleAttribute("data-over", n > max);
  }
  // over the limit: invalid. Back under: whatever it was before (your own aria-invalid stays)
  if (n > max) {
    if (!("overMax" in t.dataset)) t.dataset.overMax = t.getAttribute("aria-invalid") ?? "";
    t.setAttribute("aria-invalid", "true");
  } else if ("overMax" in t.dataset) {
    const was = t.dataset.overMax;
    delete t.dataset.overMax;
    if (was) t.setAttribute("aria-invalid", was); else t.removeAttribute("aria-invalid");
  }
}

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  /** Start one line tall and grow (smoothly) with what's typed, up to 160px, then scroll. */
  autoGrow?: boolean;
  /**
   * Count characters against this limit, into the <FieldCount> its
   * aria-describedby points at: brighter in the last 10%, red (and the box
   * aria-invalid) past it. Typing past it is allowed.
   */
  max?: number;
  /**
   * A grip in the bottom-right corner to drag the box taller or shorter
   * (within its min-/max-height: 60–360px unless set). On by default; off
   * with autoGrow, which sets the height itself.
   */
  resizable?: boolean;
};

/** The grip's three dots, joined by a small goo filter when they're pinched together. */
function Grip({ grip }: { grip: React.Ref<HTMLSpanElement> }) {
  const id = "fui-grip-" + React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <span ref={grip} className="textarea__grip" aria-hidden="true">
      <svg viewBox="0 0 20 20" width="20" height="20">
        <filter id={id} filterUnits="userSpaceOnUse" x="-10" y="-20" width="40" height="50">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.1" result="blur" />
          <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 12 -4" />
        </filter>
        <g filter={`url(#${id})`} fill="currentColor">
          <circle cx="14" cy="8" r="1.9" />
          <circle cx="14" cy="14" r="1.9" />
          <circle cx="8" cy="14" r="1.9" />
        </g>
      </svg>
    </span>
  );
}

/**
 * Textarea: the Input's box, taller (88px). It can grow with what's typed
 * (autoGrow) and count against a limit (max).
 */
export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { autoGrow = false, max, resizable = true, rows, className, ...props },
  ref,
) {
  const el = React.useRef<HTMLTextAreaElement>(null);
  const grip = React.useRef<HTMLSpanElement>(null);
  React.useImperativeHandle(ref, () => el.current!);
  const withGrip = resizable && !autoGrow;

  useIsoLayoutEffect(() => {
    if (!withGrip) return;
    const m = mount(() => new TextareaGrip(el.current!, grip.current!));
    return () => m.dispose();
  }, [withGrip]);

  useIsoLayoutEffect(() => {
    const t = el.current!;
    const m = mount(() => {
      if (autoGrow) {
        grow(t, false);
        t.addEventListener("input", () => grow(t));
      }
      if (max !== undefined) {
        t.addEventListener("input", () => count(t, max));
        count(t, max);
      }
    });
    return () => m.dispose();
  }, [autoGrow, max]);

  // a value set from outside (controlled) doesn't fire "input": follow it here
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = el.current!;
    if (autoGrow) grow(t);
    if (max !== undefined) count(t, max);
  }, [props.value, autoGrow, max]);

  const box = (
    <textarea
      ref={el}
      className={cx("fui fui-input input", className)}
      data-autogrow={autoGrow ? "" : undefined}
      rows={rows ?? (autoGrow ? 1 : undefined)}
      data-max={max}
      {...props}
    />
  );
  if (!withGrip) return box;
  return (
    <span className="fui fui-input textarea" data-disabled={props.disabled ? "" : undefined}>
      {box}
      <Grip grip={grip} />
    </span>
  );
});

/** A row under the box: the hint on the left, a <FieldCount> on the right. */
export function FieldFoot({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("field__foot", className)} {...props} />;
}

/** Where a Textarea with `max` writes its count. Give it an id and point the Textarea's aria-describedby at it. */
export function FieldCount({ className, ...props }: Omit<React.HTMLAttributes<HTMLSpanElement>, "children">) {
  return <span className={cx("field__count", className)} aria-live="polite" {...props} />;
}
