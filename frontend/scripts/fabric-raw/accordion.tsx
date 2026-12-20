"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Accordion as AccordionEngine } from "@/lib/fabricui/accordion-engine";
import "./accordion.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type AccordionProps = Omit<React.HTMLAttributes<HTMLDivElement>, "defaultValue"> & {
  /** The open item's index, -1 for none (controlled). Leave out to let it keep its own. */
  value?: number;
  /** The item open at first when uncontrolled (-1: none). */
  defaultValue?: number;
  /** Called with the open item's index (-1: none) when one is clicked open or shut. */
  onValueChange?: (value: number) => void;
  /** `AccordionItem`s. */
  children: React.ReactNode;
};

export type AccordionItemProps = {
  /** The question (the trigger). */
  title: React.ReactNode;
  /** The answer: paragraphs (`<p>`), or anything else. */
  children: React.ReactNode;
};

const ItemContext = React.createContext<{ index: number; open: boolean; id: string }>({ index: 0, open: false, id: "acc" });

/**
 * Accordion. One answer open at a time (opening one collapses the other;
 * clicking the open one closes it). Answers drop open as cloth, in the flow,
 * so the questions below move with the falling fabric, and collapse plainly.
 * Arrow keys (and Home/End) move between questions.
 */
export function Accordion({ value, defaultValue = 0, onValueChange, className, children, ...props }: AccordionProps) {
  const root = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<AccordionEngine | null>(null);
  const onChange = React.useRef(onValueChange);
  useIsoLayoutEffect(() => { onChange.current = onValueChange; });
  // the first render's open item: the markup starts there, the engine takes it from there
  const [initial] = React.useState(() => value ?? defaultValue);
  const id = React.useId();
  const syncing = React.useRef(false);
  const items = React.Children.toArray(children).filter(React.isValidElement);
  const count = items.length;
  // the open item as the engine has it, carried over when it's re-created
  const openNow = React.useRef(initial);
  const valueNow = React.useRef(value);
  useIsoLayoutEffect(() => { valueNow.current = value; });

  // controlled: show the prop's item (no onValueChange: it's the parent's own value)
  const sync = React.useCallback(() => {
    const e = engine.current, v = valueNow.current;
    if (!e || v === undefined || v === e.openIndex) return;
    syncing.current = true;
    e.toggle(v < 0 ? e.openIndex : v);
    syncing.current = false;
    openNow.current = e.openIndex;
  }, []);

  // re-created when items come or go, so new ones work too
  useIsoLayoutEffect(() => {
    const el = root.current!;
    let back = 0;
    const m = mount(() => new AccordionEngine(el, [...el.children] as HTMLElement[], {
      open: openNow.current,
      onChange: i => {
        openNow.current = i;
        if (syncing.current) return;
        onChange.current?.(i);
        // controlled, and the parent kept its value: back to it
        clearTimeout(back);
        back = window.setTimeout(sync, 0);
      },
    }));
    engine.current = m.instance;
    openNow.current = m.instance.openIndex;
    return () => { clearTimeout(back); m.dispose(); engine.current = null; };
  }, [initial, count, sync]);

  // controlled: follow the prop
  React.useEffect(() => { sync(); }, [value, sync]);

  return (
    <div ref={root} className={["fui fui-accordion acc", className].filter(Boolean).join(" ")} {...props}>
      {items.map((child, i) => (
        <ItemContext.Provider key={child.key ?? i} value={{ index: i, open: i === initial, id }}>{child}</ItemContext.Provider>
      ))}
    </div>
  );
}

/** One question and its answer, inside an `Accordion`. */
export function AccordionItem({ title, children }: AccordionItemProps) {
  const { index: i, open, id } = React.useContext(ItemContext);
  // drawn as the engine leaves it at rest (open: shown; closed: tucked behind its question)
  return (
    <div className="acc__item" data-open={open ? "" : undefined} data-visible={open ? "" : undefined}>
      <button className="acc__trigger" id={`${id}q${i}`} type="button" aria-expanded={open} aria-controls={`${id}a${i}`}>
        <span>{title}</span><svg className="icon acc__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9.00005C18 9.00005 13.5811 15 12 15C10.4188 15 6 9 6 9" /></svg>
      </button>
      <div className="cloth acc__cloth" aria-hidden="true"><canvas></canvas></div>
      <div className="acc__body" id={`${id}a${i}`} role="region" aria-labelledby={`${id}q${i}`} style={open ? undefined : { height: "15px" }}>
        <div className="acc__inner" inert={!open}>{children}</div>
      </div>
    </div>
  );
}
