"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { CalendarDropdown } from "@/lib/fabricui/calendar-engine";
import "./calendar.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type DateRange = { start: Date; end: Date };

/** A quick pick in the panel (the Date picker's Today / Tomorrow / Next week). */
export type CalendarPreset = { label: string; /** days from today */ days: number };

type CommonProps = {
  /** What the trigger says while no date is picked (single mode). */
  placeholder?: string;
  /** Quick picks above the month, single mode (the Date picker's). */
  presets?: CalendarPreset[];
  /** The panel's accessible name. */
  panelLabel?: string;
  /** Ids of what names the field (its label): the trigger reads as "<label> <date>". */
  "aria-labelledby"?: string;
  className?: string;
};

export type CalendarProps = CommonProps &
  (
    | {
        /** range: first click sets the start, second the end. single: one click picks. */
        mode?: "range";
        /** The range (controlled). */
        value?: DateRange;
        /** The starting range when uncontrolled (today, if left out). */
        defaultValue?: DateRange;
        /** Called with the new range once its end is picked. */
        onValueChange?: (value: DateRange) => void;
      }
    | {
        mode: "single";
        /** The date (controlled); null for none yet. */
        value?: Date | null;
        /** The starting date when uncontrolled (none, if left out). */
        defaultValue?: Date | null;
        /** Called with the picked date. */
        onValueChange?: (value: Date) => void;
      }
  );

const CAL_ICON = [
  "M16 2V6M8 2V6",
  "M13 4H11C7.22876 4 5.34315 4 4.17157 5.17157C3 6.34315 3 8.22876 3 12V14C3 17.7712 3 19.6569 4.17157 20.8284C5.34315 22 7.22876 22 11 22H13C16.7712 22 18.6569 22 19.8284 20.8284C21 19.6569 21 17.7712 21 14V12C21 8.22876 21 6.34315 19.8284 5.17157C18.6569 4 16.7712 4 13 4Z",
  "M3 10H21",
  "M12.1258 14H12.0008M12.1258 18H12.0008M7.625 14H7.5M7.625 18H7.5M16.625 14H16.5M12.2508 14C12.2508 14.1381 12.1389 14.25 12.0008 14.25C11.8628 14.25 11.7508 14.1381 11.7508 14C11.7508 13.8619 11.8628 13.75 12.0008 13.75C12.1389 13.75 12.2508 13.8619 12.2508 14ZM12.2508 18C12.2508 18.1381 12.1389 18.25 12.0008 18.25C11.8628 18.25 11.7508 18.1381 11.7508 18C11.7508 17.8619 11.8628 17.75 12.0008 17.75C12.1389 17.75 12.2508 17.8619 12.2508 18ZM7.75 14C7.75 14.1381 7.63807 14.25 7.5 14.25C7.36193 14.25 7.25 14.1381 7.25 14C7.25 13.8619 7.36193 13.75 7.5 13.75C7.63807 13.75 7.75 13.8619 7.75 14ZM7.75 18C7.75 18.1381 7.63807 18.25 7.5 18.25C7.36193 18.25 7.25 18.1381 7.25 18C7.25 17.8619 7.36193 17.75 7.5 17.75C7.63807 17.75 7.75 17.8619 7.75 18ZM16.75 14C16.75 14.1381 16.6381 14.25 16.5 14.25C16.3619 14.25 16.25 14.1381 16.25 14C16.25 13.8619 16.3619 13.75 16.5 13.75C16.6381 13.75 16.75 13.8619 16.75 14Z",
];

const strip = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const fmt = (d: Date, weekday?: "short" | "long") => d.toLocaleDateString("en-US", { weekday, month: "short", day: "numeric" });
const sameDay = (a: Date | null | undefined, b: Date | null | undefined) => (a ? a.getTime() : -1) === (b ? strip(b).getTime() : -1);

/** The trigger's text for a value, as the engine writes it (for the first paint, before it runs). */
function labelText(start: Date | null, end: Date | null, placeholder: string) {
  if (!start) return placeholder;
  start = strip(start);
  end = strip(end ?? start);
  if (start.getTime() === end.getTime()) return fmt(start, "long");
  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) return `${fmt(start)} – ${end.getDate()}`;
  return `${fmt(start)} – ${fmt(end)}`;
}

/**
 * Calendar. A trigger showing the dates; click it and the month drops open
 * like fabric (a cloth that falls, catches and settles), collapses plainly
 * on close. Range mode: the first click sets the start, the second the end
 * (a band previews it as you hover) and it closes. Single mode: one click
 * picks. Arrow keys move through the days, Escape or a click outside closes.
 */
export function Calendar(props: CalendarProps) {
  const { mode = "range", value, defaultValue, onValueChange, placeholder = "Pick a date", presets, className } = props;
  const single = mode === "single";
  const panelLabel = props.panelLabel ?? (single ? "Choose a date" : "Choose dates");
  const labelledBy = props["aria-labelledby"];
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<CalendarDropdown | null>(null);
  const onChange = React.useRef(onValueChange as ((v: unknown) => void) | undefined);
  useIsoLayoutEffect(() => { onChange.current = onValueChange as (v: unknown) => void; });
  const id = React.useId();
  const bodyId = `${id}-body`, valueId = `${id}-value`;

  // the value the engine starts from (read once)
  const [initial] = React.useState(() => {
    const v = value !== undefined ? value : defaultValue;
    if (single) return { start: (v as Date | null | undefined) ?? null, end: null as Date | null };
    const r = v as DateRange | undefined;
    return { start: r?.start ?? null, end: r?.end ?? null };   // (no date: the engine opens on today once mounted)
  });
  const [initialLabel] = React.useState(() => labelText(initial.start, initial.end, placeholder));

  useIsoLayoutEffect(() => {
    const m = mount(() => new CalendarDropdown(root.current!, {
      mode,
      placeholder,
      start: initial.start,
      end: initial.end,
      onChange: (v: unknown) => onChange.current?.(v),
    }));
    engine.current = m.instance;
    return () => { m.dispose(); engine.current = null; };
    // set up once; the value is synced below
  }, []);

  // controlled: follow the prop (the engine keeps its own state on a pick)
  React.useEffect(() => {
    const e = engine.current;
    if (!e || value === undefined) return;
    if (single) {
      const d = value as Date | null;
      if (!sameDay(e.start, d)) e.setValue(d);
    } else {
      const r = value as DateRange;
      if (!e.pending && (!sameDay(e.start, r.start) || !sameDay(e.end, r.end))) e.setValue(r.start, r.end);
    }
  }, [value, single]);

  return (
    <div ref={root} className={["fui fui-calendar cal", className].filter(Boolean).join(" ")}>
      <div className="cal__panel">
        <div className="cal__shadow" aria-hidden="true" />
        <div className="cloth cal__cloth" aria-hidden="true"><canvas className="cal__shade" /></div>
        <button
          className="cal__trigger"
          type="button"
          aria-haspopup="dialog"
          aria-expanded="false"
          aria-controls={bodyId}
          aria-labelledby={labelledBy ? `${labelledBy} ${valueId}` : undefined}
        >
          <span className="cal__label">
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{CAL_ICON.map(d => <path key={d} d={d} />)}</svg>
            <span data-label="" id={labelledBy ? valueId : undefined} className={initial.start ? undefined : "muted"} suppressHydrationWarning>{initialLabel}</span>
          </span>
          <svg className="icon cal__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" /></svg>
        </button>

        <div className="cal__body" id={bodyId} role="dialog" aria-label={panelLabel}>
          <div className="cal__clip">
            <div className="cal__inner" inert>
              {presets && presets.length > 0 && (
                <div className="cal__presets">
                  {presets.map(p => (
                    <button key={p.label} className="cal__preset" type="button" data-preset={p.days}>{p.label}</button>
                  ))}
                </div>
              )}
              <div className="cal__nav">
                <button className="cal__step" type="button" data-step="-1" aria-label="Previous month">
                  <svg className="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6C15 6 9.00001 10.4189 9 12C8.99999 13.5812 15 18 15 18" /></svg>
                </button>
                <span className="cal__month" data-month="" aria-live="polite" />
                <button className="cal__step" type="button" data-step="1" aria-label="Next month">
                  <svg className="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.00005 6C9.00005 6 15 10.4189 15 12C15 13.5812 9 18 9 18" /></svg>
                </button>
              </div>
              <div className="cal__weekdays" aria-hidden="true">
                <span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>
              </div>
              <div className="cal__grid" data-grid="" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
