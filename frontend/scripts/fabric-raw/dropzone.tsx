"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Dropzone as ZoneEngine, UploadList } from "@/lib/fabricui/dropzone-engine";
import "./button.css";
import "./progress.css";
import "./dropzone.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** A file, or anything with a name and a size in bytes (a pretend one, for a demo). */
export type DropFile = File | { name: string; size: number; [key: string]: unknown };

/** Sends one file. Call onProgress with 0–1 as it goes; reject to fail (the row offers Retry); stop when signal aborts. */
export type UploadFn = (file: DropFile, options: { onProgress: (p: number) => void; signal: AbortSignal }) => Promise<unknown>;

export type DropzoneHandle = {
  /** Files arriving from code: the cloth takes them as if dropped. */
  drop: (files: DropFile[]) => void;
  /** Take every file out of the list. */
  clear: () => void;
  /**
   * Make an element a file that can be dragged in (mouse or touch), or
   * clicked to drop it in. make() returns a fresh file each time. Returns a
   * function that undoes it. Give the element `fui fui-dropzone chip` for the
   * library's look.
   */
  sample: (el: HTMLElement, make: () => DropFile) => () => void;
};

export type DropzoneProps = Omit<React.HTMLAttributes<HTMLDivElement>, "title" | "children"> & {
  /** The drop area's text (wrap the word "browse" in <u>). */
  title: React.ReactNode;
  /** The dim line under it. */
  hint?: React.ReactNode;
  /** The drop area's icon (an <svg className="icon">). */
  icon?: React.ReactNode;
  /** What screen readers hear for the drop area. */
  label: string;
  /** One-line, for a field in a form. */
  compact?: boolean;
  /** Called with the files as they arrive, before any upload. */
  onFiles?: (files: DropFile[]) => void;
  /** Sends each file; with it, the zone keeps a list of uploads with a bar each. */
  upload?: UploadFn;
  /** Largest file, in bytes. */
  maxSize?: number;
  /** Extensions it takes, like [".pdf"]. */
  accept?: string[];
  /** One file at a time: a new one replaces it. */
  single?: boolean;
  /** Called when the number of files in the list changes. */
  onCountChange?: (count: number) => void;
  /** ms after the drop before the files are handed over (so the dip lands first). */
  handoff?: number;
  /** How quickly the cloth settles after a drop (0–1). */
  settle?: number;
  /** Goes between the drop area and the list (a header with a count and Clear, say). */
  children?: React.ReactNode;
};

/**
 * Dropzone. Drop files in (or click / press Enter to browse), then watch them
 * upload. While files are dragged over, the drop area turns to cloth held at
 * its edges and sags under the pointer; the drop lands with a dip, a bounce
 * and a ring running out from where it hit. Each file gets a row with the
 * library's Progress bar; rows arrive with a small spring and close up when
 * removed. Without WebGL or with reduced motion, the area just lightens.
 */
export const Dropzone = React.forwardRef<DropzoneHandle, DropzoneProps>(function Dropzone(
  { title, hint, icon, label, compact = false, onFiles, upload, maxSize, accept, single = false, onCountChange, handoff, settle, children, className, ...props },
  ref,
) {
  const frame = React.useRef<HTMLDivElement>(null);
  const listEl = React.useRef<HTMLDivElement>(null);
  const zone = React.useRef<ZoneEngine | null>(null);
  const list = React.useRef<UploadList | null>(null);
  const cbs = React.useRef({ onFiles, upload, onCountChange });
  useIsoLayoutEffect(() => { cbs.current = { onFiles, upload, onCountChange }; });

  useIsoLayoutEffect(() => {
    const l = new UploadList(listEl.current!, {
      upload: (f, o) => cbs.current.upload ? cbs.current.upload(f, o) : Promise.resolve(),
      maxSize,
      accept,
      single,
      onChange: n => cbs.current.onCountChange?.(n),
    });
    const m = mount(() => new ZoneEngine(frame.current!, {
      multiple: !single,
      accept: accept?.join(",") ?? "",
      handoff,
      settle,
      onFiles: files => { cbs.current.onFiles?.(files); if (cbs.current.upload) l.add(files); },
    }));
    zone.current = m.instance;
    list.current = l;
    return () => { l.destroy(); zone.current = list.current = null; m.dispose(); listEl.current?.replaceChildren(); };
    // set up once: the options are read when it starts
  }, []);

  React.useImperativeHandle(ref, () => ({
    drop: files => zone.current?.drop(files as File[]),
    clear: () => list.current?.clear(),
    sample: (el, make) => zone.current?.sample(el, make) ?? (() => {}),
  }), []);

  return (
    <div ref={frame} className={cx("fui fui-dropzone dz", compact && "dz--compact", className)} {...props}>
      <div className="dz-wrap">
        <div className="cloth dz__cloth" aria-hidden="true"><canvas /></div>
        <div className={cx("dz__prompt", compact && "dz__prompt--compact")} aria-label={label}>
          <div className="dz__content">
            {icon && <span className="dz__icon">{icon}</span>}
            {compact
              ? <span className="dz__text"><span className="dz__title">{title}</span>{hint && <span className="dz__hint">{hint}</span>}</span>
              : <><span className="dz__title">{title}</span>{hint && <span className="dz__hint">{hint}</span>}</>}
          </div>
        </div>
      </div>
      {children}
      <div ref={listEl} className="up-list" />
    </div>
  );
});
