"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { weave as drawWeave, speaker } from "@/lib/fabricui/avatar-engine";
import "./avatar.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** "Mira Chen" → "MC" */
const initialsOf = (name = "") => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
};

export type AvatarStatus = "online" | "away" | "busy" | "offline";

type Common = {
  /** The person's name: their initials, the weave's seed, and the label for screen readers. */
  name?: string;
  /** 24, 32, 40 (default) or 56px */
  size?: "xs" | "sm" | "md" | "lg";
  /** A 1-bit dither pattern made from the name, instead of the initials: unique to them, the same every time. */
  weave?: boolean;
  /** A dot in the corner. It pops when it changes. */
  status?: AvatarStatus;
  /** No label of its own (when what it sits in already names the person). */
  decorative?: boolean;
  /** Shown instead of the initials ("+3", say). */
  children?: React.ReactNode;
};

export type AvatarProps =
  | (Common & { as?: "span" } & Omit<React.HTMLAttributes<HTMLSpanElement>, "children">)
  | (Common & { as: "button" } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children">);

/**
 * Avatar. A person, small: their initials, or a weave made from their name.
 * as="button" makes it a button (in a group you can tab through, say).
 */
export function Avatar(allProps: AvatarProps) {
  const { name, size = "md", weave = false, status, decorative = false, children, className, as = "span", ...props } = allProps;
  const el = React.useRef<HTMLElement>(null);
  const dot = React.useRef<HTMLSpanElement>(null);

  // the weave is drawn into an <img> the engine adds (and taken away when it's turned off)
  useIsoLayoutEffect(() => {
    if (weave) drawWeave(el.current!);
    else el.current!.querySelector(":scope > img.avatar__weave")?.remove();
  }, [weave, name, size]);

  // the weave is drawn in the theme's colours: redraw it when the page's theme changes
  React.useEffect(() => {
    if (!weave) return;
    const mo = new MutationObserver(recs => { if (el.current && recs.some(r => r.target.contains(el.current))) drawWeave(el.current); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"], subtree: true });
    return () => mo.disconnect();
  }, [weave]);

  // the status dot pops when it changes
  const was = React.useRef(status);
  React.useEffect(() => {
    if (was.current === status) return;
    was.current = status;
    const d = dot.current;
    if (!d) return;
    d.setAttribute("data-pop", "");
    const t = setTimeout(() => d.removeAttribute("data-pop"), 110);
    return () => clearTimeout(t);
  }, [status]);

  const shared = {
    className: cx("fui fui-avatar avatar", `avatar--${size}`, className),
    "data-name": name,
    "data-weave": weave ? "" : undefined,
  };
  const inside = (
    <>
      {children ?? initialsOf(name)}
      {status && <span ref={dot} className="avatar__status" data-status={status} />}
    </>
  );
  if (as === "button") {
    return (
      <button ref={el as React.Ref<HTMLButtonElement>} type="button" aria-label={decorative ? undefined : name} {...shared} {...(props as React.ButtonHTMLAttributes<HTMLButtonElement>)}>
        {inside}
      </button>
    );
  }
  return (
    <span ref={el as React.Ref<HTMLSpanElement>} role={decorative ? undefined : "img"} aria-label={decorative ? undefined : name} {...shared} {...(props as React.HTMLAttributes<HTMLSpanElement>)}>
      {inside}
    </span>
  );
}

/**
 * A group: overlapping avatars that fan open on hover and focus, each sliding
 * right by its place so the gaps open evenly. Put Avatars in it (as="button"
 * so people can tab to them).
 */
export function AvatarStack({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const el = React.useRef<HTMLDivElement>(null);
  // each avatar's place, for the fan's stagger and spread
  useIsoLayoutEffect(() => {
    [...el.current!.children].forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(i)));
  });
  return <div ref={el} className={cx("fui fui-avatar avatar-stack", className)} {...props} />;
}

export type AvatarSpeakerProps = React.HTMLAttributes<HTMLSpanElement> & {
  /** While true, the avatar turns to cloth and soft ripples run out from its middle, like a voice. */
  speaking?: boolean;
  /** One Avatar. */
  children: React.ReactNode;
};

/** Whoever's speaking: their avatar ripples like cloth; when they stop it lies flat again. */
export function AvatarSpeaker({ speaking = false, children, className, ...props }: AvatarSpeakerProps) {
  const wrap = React.useRef<HTMLSpanElement>(null);
  const h = React.useRef<ReturnType<typeof speaker> | null>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => speaker(wrap.current!));
    h.current = m.instance;
    return () => { m.instance.speak(false); m.instance.veil.cut(); h.current = null; m.dispose(); };
  }, []);
  useIsoLayoutEffect(() => { h.current?.speak(speaking); }, [speaking]);
  return (
    <span ref={wrap} className={cx("fui fui-avatar avatar-speaker", className)} {...props}>
      <span className="cloth avatar-speaker__cloth" aria-hidden="true"><canvas /></span>
      {children}
    </span>
  );
}
