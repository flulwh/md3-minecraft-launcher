"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Folder as FolderEngine } from "@/lib/fabricui/folder-engine";
import "./folder.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type FolderProps = Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> & {
  /** Open or shut, if you control it. */
  open?: boolean;
  /** Start open, when you don't. */
  defaultOpen?: boolean;
  /** Called when it's opened or shut (a click, a pull, Enter or Space; Escape shuts it). */
  onOpenChange?: (open: boolean) => void;
  /** How many blank papers are in it, when it isn't given its own. Default 3. */
  files?: number;
  /** What screen readers call it. Default "Folder". */
  label?: string;
  /** Its own papers, back to front: each child is one sheet. Without them, blank ones. */
  children?: React.ReactNode;
};

export type FolderHandle = { open: () => void; close: () => void; toggle: () => void };

// the outline and seams at the default size (224 × 200), until it's measured
const W = 224, H = 200, FH = H * 0.6;
const OUTLINE = FolderEngine.outline(W, H), RIM = FolderEngine.outline(W, H, 0.75);
const BACK_SEAM = FolderEngine.outline(W, H, FolderEngine.SEAM), FRONT_SEAM = FolderEngine.box(W, FH, FolderEngine.SEAM, 7);

// the bottom's blur: where it starts going soft, and where it's softest (shares of the body's height)
const SOFT = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='100' preserveAspectRatio='none'%3E%3ClinearGradient id='g' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0.5' stop-opacity='0'/%3E%3Cstop offset='0.74' stop-opacity='1'/%3E%3C/linearGradient%3E%3Crect width='10' height='100' fill='url(%23g)'/%3E%3C/svg%3E";
const SOFTER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='100' preserveAspectRatio='none'%3E%3ClinearGradient id='g' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='0.66' stop-opacity='0'/%3E%3Cstop offset='0.9' stop-opacity='1'/%3E%3C/linearGradient%3E%3Crect width='10' height='100' fill='url(%23g)'/%3E%3C/svg%3E";
// the body reaches 40px past the folder each side and 30px below it
const BW = W + 80, BH = H + 70;

/** A seam: stitches of thread, each going into the cloth at a hole at either end, lit along its round. */
function Seam({ d }: { d: string }) {
  return (
    <svg className="fdr-seam" aria-hidden="true">
      <path className="fdr-hole" d={d} />
      <path className="fdr-thread" d={d} />
      <path className="fdr-glint" d={d} />
    </svg>
  );
}

/** A blank paper: a heading and a few lines, in light grey. */
function Blank({ i }: { i: number }) {
  const lines = [["62%", "88%", "74%", "80%"], ["48%", "92%", "66%", "84%"], ["56%", "78%", "90%", "60%"]][i % 3];
  return (
    <>
      <span className="fdr-sk fdr-sk--head" style={{ width: lines[0] }} />
      {lines.slice(1).map((w, k) => <span key={k} className="fdr-sk" style={{ width: w }} />)}
      <span className="fdr-sk fdr-sk--block" />
    </>
  );
}

/**
 * Folder. A folder made of fabric (black, or white in light mode: woven, stitched, a rolled hem),
 * with papers in it. Point at it and the papers peek up; click it, or pull
 * the front down, and the front tips open and the papers rise and fan. The
 * front is cloth to the touch: it dents under the pointer, and pressed and
 * dragged it comes with your finger, drawn into one fold behind it, then
 * springs back. Its bottom fades out in a blur.
 */
export const Folder = React.forwardRef<FolderHandle, FolderProps>(function Folder(
  { open, defaultOpen = false, onOpenChange, files = 3, label = "Folder", className, children, ...props },
  ref,
) {
  const el = React.useRef<HTMLDivElement>(null);
  const engine = React.useRef<FolderEngine | null>(null);
  const cb = React.useRef(onOpenChange);
  const start = React.useRef(open ?? defaultOpen);
  useIsoLayoutEffect(() => { cb.current = onOpenChange; });

  useIsoLayoutEffect(() => {
    const m = mount(() => new FolderEngine(el.current!, { open: start.current, onOpenChange: v => cb.current?.(v) }));
    engine.current = m.instance;
    return () => { m.dispose(); engine.current = null; };
  }, []);

  // controlled: go to the state it's given
  React.useEffect(() => {
    if (open !== undefined) engine.current?.setOpen(open, true);
  }, [open]);

  React.useImperativeHandle(ref, () => ({
    open: () => engine.current?.setOpen(true),
    close: () => engine.current?.setOpen(false),
    toggle: () => engine.current?.toggle(),
  }), []);

  const fid = "fdr-blur-" + React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const own = React.Children.toArray(children);
  const papers = own.length ? own : Array.from({ length: files }, (_, i) => <Blank key={i} i={i} />);

  return (
    <div
      ref={el}
      {...props}
      className={["fui fui-folder fdr", className].filter(Boolean).join(" ")}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-expanded={open ?? defaultOpen}
      data-no-swipe=""
    >
      {/* the bottom's progressive blur: sharp, then a little soft, then very soft, crossfaded down it */}
      <svg className="fdr-defs" width="0" height="0" aria-hidden="true">
        <filter id={fid} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage className="fdr-ramp" href={SOFT} x="0" y="0" width={BW} height={BH} preserveAspectRatio="none" result="g1" />
          <feImage className="fdr-ramp" href={SOFTER} x="0" y="0" width={BW} height={BH} preserveAspectRatio="none" result="g2" />
          <feGaussianBlur in="SourceGraphic" stdDeviation="2.4" result="b1" />
          <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b2" />
          <feComposite in="SourceGraphic" in2="g1" operator="out" result="s0" />
          <feComposite in="b1" in2="g1" operator="in" result="s1" />
          <feComposite in="s0" in2="s1" operator="arithmetic" k2="1" k3="1" result="x1" />
          <feComposite in="x1" in2="g2" operator="out" result="t0" />
          <feComposite in="b2" in2="g2" operator="in" result="t1" />
          <feComposite in="t0" in2="t1" operator="arithmetic" k2="1" k3="1" />
        </filter>
      </svg>
      <div className="fdr-body" style={{ filter: `url(#${fid})` }}>
        <div className="fdr-frame">
          <div className="fdr-back" style={{ clipPath: `path("${OUTLINE}")` }}>
            <svg className="fdr-rim" aria-hidden="true"><path d={RIM} /></svg>
            <Seam d={BACK_SEAM} />
          </div>
          {papers.map((p, i) => (
            <div key={i} className="fdr-file" style={{ "--i": i, "--n": papers.length } as React.CSSProperties}>{p}</div>
          ))}
          <div className="fdr-shade" aria-hidden="true" />
          <div className="fdr-front">
            <Seam d={FRONT_SEAM} />
          </div>
          <canvas className="fdr-canvas" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
});
