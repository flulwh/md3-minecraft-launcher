"use client";

import * as React from "react";
import { mount } from "@/lib/fabricui/mount";
import { Toaster as ToasterEngine, agent as agentToast } from "@/lib/fabricui/toast-engine";
import "./button.css";
import "./toast.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export type ToastKind = "success" | "error" | "info";

export type ToastOptions = {
  title: string;
  description?: string;
  /** The icon (and an error is announced as an alert). */
  kind?: ToastKind;
  /** A small button in place of the close button (Undo, say); clicking it also dismisses the toast. */
  action?: { label: string; onClick?: () => void };
  /** ms before it goes by itself (the Toaster's duration by default); 0 keeps it until dismissed. */
  duration?: number;
};

/** A toast on screen: `toast.dismiss(handle)` takes it away. */
export type ToastHandle = ReturnType<ToasterEngine["show"]>;

export type AgentState = "working" | "waiting" | "done" | "failed";

export type AgentStep = {
  title?: string;
  description?: string;
  state?: AgentState;
  /** 0–1: how full the weave is while working. */
  progress?: number;
  /** Small buttons on the right; look is the Button variant (soft by default). One without onClick dismisses the toast. */
  actions?: { label: string; look?: "primary" | "ghost" | "soft" | "danger"; onClick?: (h: AgentToast) => void }[];
  /** ms before it goes by itself; 0 (the default) keeps it until acted on. */
  expire?: number;
};

/** An agent toast: one toast that follows one task, changing in place. */
export type AgentToast = {
  step: (s: AgentStep) => AgentToast;
  dismiss: () => void;
  readonly gone: boolean;
};

// the toasters on the page, newest last: toast() shows on the newest
const toasters: ToasterEngine[] = [];

function current() {
  const t = toasters[toasters.length - 1];
  if (!t && process.env.NODE_ENV !== "production") console.warn("toast(): no <Toaster /> on the page");
  return t;
}

/** Show a toast on the page's <Toaster />. */
export function toast(options: ToastOptions): ToastHandle | undefined {
  return current()?.show(options);
}
toast.success = (title: string, o: Omit<ToastOptions, "title" | "kind"> = {}) => toast({ ...o, title, kind: "success" });
toast.error = (title: string, o: Omit<ToastOptions, "title" | "kind"> = {}) => toast({ ...o, title, kind: "error" });
toast.info = (title: string, o: Omit<ToastOptions, "title" | "kind"> = {}) => toast({ ...o, title, kind: "info" });
/** Take a toast away. */
toast.dismiss = (handle: ToastHandle | undefined) => { if (handle) current()?.dismiss(handle); };
/**
 * An agent toast: a weave on the left shimmers while the task works and fills
 * with its progress, breathes while it waits for you, and settles into a tick
 * (done) or a cross (failed). Move it on with `.step({ … })`.
 */
toast.agent = (s: { title: string; description?: string; state?: AgentState; progress?: number }): AgentToast | undefined => {
  const t = current();
  return t ? (agentToast(t, s) as AgentToast) : undefined;
};

export type ToasterProps = {
  /** At most this many show at once; the oldest makes room. */
  max?: number;
  /** ms before a toast goes by itself (paused while the pointer is over the stack). */
  duration?: number;
  className?: string;
};

/**
 * Toaster: where toasts appear — a 360px stack placed absolutely, 76px from
 * the top of its nearest positioned ancestor, centred. Each card drops in as
 * cloth from the top of the stack, newest on top, pushing the others down as
 * it falls; dismissed toasts collapse plainly and the stack closes up.
 */
export function Toaster({ max = 3, duration = 4000, className }: ToasterProps) {
  const list = React.useRef<HTMLOListElement>(null);
  useIsoLayoutEffect(() => {
    const m = mount(() => new ToasterEngine(list.current!, { max, duration }));
    toasters.push(m.instance);
    return () => {
      const i = toasters.indexOf(m.instance);
      if (i >= 0) toasters.splice(i, 1);
      m.dispose();
      list.current?.replaceChildren();
    };
  }, [max, duration]);
  return (
    <ol ref={list} className={["fui fui-toast toasts", className].filter(Boolean).join(" ")} aria-live="polite" aria-label="Notifications" />
  );
}
