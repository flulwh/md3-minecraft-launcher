import { createContext, createEffect, createSignal, createUniqueId, onCleanup, onMount, Show, splitProps, useContext, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { FabricSurface } from "./fabric-sx";
import { Dialog as DialogEngine } from "../lib/fabricui/dialog-engine";
import { Tooltips } from "../lib/fabricui/tooltip-engine";
import { Toaster } from "../lib/fabricui/toast-engine";
import { mount } from "../lib/fabricui/mount";
import "../components/fabricui/dialog.css";
import "../components/fabricui/tooltip.css";
import "../components/fabricui/toast.css";
import "./fabric-overlays.css";

const Surface = FabricSurface;
const cx = (...names: unknown[]) => names.filter(Boolean).join(" ");
const sxList = (...values: unknown[]) => values.flatMap(value => Array.isArray(value) ? value : [value]).filter(value => value != null);
const DialogContext = createContext<{ titleId: string }>();
const dialogStack: HTMLElement[] = [];
let originalOverflow = "";
const focusable = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('a[href],area[href],button,input,select,textarea,iframe,[contenteditable="true"],[tabindex]')).filter(el => !el.matches(':disabled,[disabled],[tabindex="-1"],input[type="hidden"]') && !el.closest('[hidden],[inert],[aria-hidden="true"]') && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden");

/** Controlled modal: close requests never mutate open or call back during prop cleanup. */
export function Dialog(props: any): JSX.Element {
  const titleId = `fabric-dialog-title-${createUniqueId()}`;
  return <Show when={props.open}><Portal><DialogContext.Provider value={{ titleId }}><OpenDialog {...props} titleId={titleId} /></DialogContext.Provider></Portal></Show>;
}

function OpenDialog(props: any): JSX.Element {
  let root!: HTMLDivElement;
  let backdrop!: HTMLDivElement;
  const [p, rest] = splitProps(props, ["open", "children", "onClose", "onKeyDown", "maxWidth", "fullWidth", "fullScreen", "PaperProps", "sx", "class", "className", "titleId", "disableEscapeKeyDown", "disableAutoFocus", "disableEnforceFocus", "disableRestoreFocus", "keepMounted", "TransitionProps", "transitionDuration", "scroll", "BackdropProps", "hideBackdrop"]);
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  const topmost = () => dialogStack.at(-1) === root;
  const requestClose = (event: Event, reason: string) => { if (topmost()) p.onClose?.(event, reason); };
  onMount(() => {
    if (!dialogStack.length) { originalOverflow = document.body.style.overflow; document.body.style.overflow = "hidden"; }
    dialogStack.push(root);
    // Intercept the stock engine's button-only focus trap and unconditional close.
    // The compatibility layer includes form fields/links and respects controlled open.
    const onKey = (event: KeyboardEvent) => {
      if (!topmost()) return;
      p.onKeyDown?.(event);
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        if (!event.defaultPrevented && !p.disableEscapeKeyDown) { event.preventDefault(); requestClose(event, "escapeKeyDown"); }
      } else if (event.key === "Tab") {
        event.stopImmediatePropagation();
        if (event.defaultPrevented) return;
        const items = focusable(root), first = items[0], last = items.at(-1), active = document.activeElement;
        if (!first) { event.preventDefault(); root.focus(); }
        else if (event.shiftKey && (active === first || !items.includes(active as HTMLElement))) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && (active === last || !items.includes(active as HTMLElement))) { event.preventDefault(); first.focus(); }
      }
    };
    const onFocus = (event: FocusEvent) => {
      if (topmost() && !p.disableEnforceFocus && !root.contains(event.target as Node)) (focusable(root)[0] ?? root).focus({ preventScroll: true });
    };
    root.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    // Engine-generated close callbacks are intentionally not forwarded: controlled
    // close requests are handled above and by the real backdrop below.
    const engineBackdrop = document.createElement("div");
    const engineTrigger = document.createElement("button");
    let canvasReady = false;
    try {
      const canvas = root.querySelector<HTMLCanvasElement>("canvas");
      canvasReady = !!canvas?.getContext("webgl", { alpha: true });
    } catch { canvasReady = false; }
    const mounted = canvasReady ? mount(() => new DialogEngine(root, { trigger: engineTrigger, backdrop: engineBackdrop })) : undefined;
    mounted?.instance.open();
    root.style.marginTop = "";
    backdrop.dataset.state = "open";
    if (!mounted) { root.setAttribute("data-open", ""); root.setAttribute("data-visible", ""); }
    if (!p.disableAutoFocus) (root.querySelector<HTMLElement>("[autofocus]") ?? focusable(root)[0] ?? root).focus({ preventScroll: true });
    onCleanup(() => {
      root.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
      const wasTop = topmost();
      const index = dialogStack.indexOf(root); if (index >= 0) dialogStack.splice(index, 1);
      mounted?.dispose();
      if (!dialogStack.length) document.body.style.overflow = originalOverflow;
      if (wasTop && !p.disableRestoreFocus && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    });
  });
  const maxWidth = () => p.maxWidth === false ? "none" : ({ xs: "444px", sm: "600px", md: "900px", lg: "1200px", xl: "1536px" } as Record<string, string>)[p.maxWidth ?? "sm"] ?? p.maxWidth;
  return <Surface class={cx("fui-dialog fabric-dialog-overlay", p.class, p.className)} sx={p.sx}>
    <div ref={backdrop} class="dlg-backdrop fabric-dialog-backdrop" style={{ background: p.hideBackdrop ? "transparent" : undefined }} onClick={(event) => requestClose(event, "backdropClick")} />
    <Surface {...rest} {...p.PaperProps} as={p.PaperProps?.component ?? "div"} ref={(element: HTMLDivElement) => { root = element; }} role={p.PaperProps?.role ?? rest.role ?? "dialog"} aria-modal="true" aria-labelledby={rest["aria-label"] ? rest["aria-labelledby"] : rest["aria-labelledby"] ?? p.titleId} tabIndex={-1}
      class={cx("dlg fabric-dialog MuiDialog-paper", p.PaperProps?.class, p.PaperProps?.className)} sx={sxList({ maxWidth: maxWidth(), width: p.fullWidth ? "calc(100% - 64px)" : "auto" }, p.fullScreen ? { width: "100%", maxWidth: "none", height: "100%", margin: 0 } : undefined, p.PaperProps?.sx)}>
      <div class="dlg__cloth cloth" aria-hidden="true"><canvas /></div>
      <div class="dlg__body fabric-dialog-body"><div class="dlg__inner fabric-dialog-inner">{p.children}</div></div>
    </Surface>
  </Surface>;
}

export function DialogTitle(props: any): JSX.Element {
  const context = useContext(DialogContext);
  const [p, rest] = splitProps(props, ["component", "children", "sx", "class", "className"]);
  return <Surface as={p.component ?? "h2"} {...rest} id={rest.id ?? context?.titleId} class={cx("dlg__title fabric-dialog-title MuiDialogTitle-root", p.class, p.className)} sx={p.sx}>{p.children}</Surface>;
}
export function DialogContent(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["children", "sx", "class", "className", "dividers"]);
  return <Surface {...rest} class={cx("fabric-dialog-content MuiDialogContent-root", p.dividers && "fabric-dialog-content--dividers", p.class, p.className)} sx={p.sx}>{p.children}</Surface>;
}
export function DialogContentText(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["component", "children", "sx", "class", "className"]);
  return <Surface as={p.component ?? "p"} {...rest} class={cx("dlg__desc fabric-dialog-text MuiDialogContentText-root", p.class, p.className)} sx={p.sx}>{p.children}</Surface>;
}
export function DialogActions(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["children", "sx", "class", "className", "disableSpacing"]);
  return <Surface {...rest} class={cx("dlg__actions fabric-dialog-actions MuiDialogActions-root", p.class, p.className)} sx={p.sx}>{p.children}</Surface>;
}

export function Tooltip(props: { title?: JSX.Element | string; children?: JSX.Element; [key: string]: unknown }): JSX.Element {
  let trigger!: HTMLSpanElement, scope!: HTMLDivElement, tip!: HTMLDivElement, content!: HTMLSpanElement;
  let engine: Tooltips | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false;
  let described: HTMLElement | undefined;
  let oldDescription: string | null = null;
  const id = `fabric-tooltip-${createUniqueId()}`;
  const hide = () => {
    clearTimeout(timer); active = false; engine?.hide(); tip?.setAttribute("aria-hidden", "true");
    if (described) { if (oldDescription === null) described.removeAttribute("aria-describedby"); else described.setAttribute("aria-describedby", oldDescription); described = undefined; }
  };
  const show = () => {
    if (!engine || props.title == null || props.title === "" || props.title === false) return;
    clearTimeout(timer); active = true;
    engine.show(trigger, content.innerHTML); tip.setAttribute("aria-hidden", "false");
    if (!described) { described = trigger.querySelector<HTMLElement>("button,a,input,[tabindex]") ?? trigger; oldDescription = described.getAttribute("aria-describedby"); described.setAttribute("aria-describedby", [oldDescription, id].filter(Boolean).join(" ")); }
  };
  onMount(() => {
    const mounted = mount(() => new Tooltips(scope, tip)); engine = mounted.instance;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
    const reposition = () => { if (active) show(); };
    document.addEventListener("keydown", onEscape); window.addEventListener("resize", reposition); window.addEventListener("scroll", hide, true);
    onCleanup(() => { hide(); document.removeEventListener("keydown", onEscape); window.removeEventListener("resize", reposition); window.removeEventListener("scroll", hide, true); mounted.dispose(); engine = undefined; });
  });
  createEffect(() => { const title = props.title; if (title == null || title === "" || title === false) hide(); else if (active) show(); });
  return <>
    <span ref={trigger} class={cx("fabric-tooltip-trigger", props.class, props.className)} data-side={String(props.placement ?? "top").startsWith("bottom") ? "bottom" : "top"}
      onPointerEnter={(event) => { if (event.pointerType !== "touch" && !props.disableHoverListener) { clearTimeout(timer); timer = setTimeout(show, Number(props.enterDelay ?? 500)); } }} onPointerLeave={hide}
      onFocusIn={() => { if (!props.disableFocusListener) show(); }} onFocusOut={hide} onPointerDown={hide}>{props.children}<span ref={content} hidden>{props.title}</span></span>
    <Portal><div ref={scope} class="fui-tooltip fabric-tooltip-layer"><div ref={tip} id={id} class="tip" role="tooltip" aria-hidden="true" data-state="closed" /></div></Portal>
  </>;
}

export function Snackbar(props: { open?: boolean; message?: JSX.Element | string; children?: JSX.Element; autoHideDuration?: number; onClose?: (event?: Event, reason?: string) => void; anchorOrigin?: unknown; sx?: unknown; severity?: string }): JSX.Element {
  return <Show when={props.open}><Portal><OpenSnackbar {...props} /></Portal></Show>;
}
function OpenSnackbar(props: any): JSX.Element {
  let list!: HTMLDivElement;
  let fallback!: HTMLDivElement;
  const [target, setTarget] = createSignal<HTMLElement>();
  const [fallbackMode, setFallbackMode] = createSignal(false);
  let closed = false;
  const requestClose = (event?: Event, reason = "timeout") => { if (!closed) { closed = true; props.onClose?.(event, reason); } };
  onMount(() => {
    // One engine per existing store item: ownership/timers never escape to a new store.
    let mounted: ReturnType<typeof mount> | undefined;
    if (typeof matchMedia === "function") {
      try {
        mounted = mount(() => {
          const toaster = new Toaster(list, { duration: 0, max: 1 });
          const toast = toaster.show({ title: "", kind: props.severity ?? "info", duration: 0 });
          const close = toast.el.querySelector<HTMLButtonElement>(".toast__close");
          close?.setAttribute("aria-label", "关闭通知");
          close?.addEventListener("click", event => { event.stopImmediatePropagation(); requestClose(event, "closeButton"); }, true);
          setTarget(toast.el.querySelector<HTMLElement>(".toast__title") ?? undefined);
          return toaster;
        });
      } catch { mounted = undefined; }
    }
    if (!mounted) { setFallbackMode(true); setTarget(fallback); }
    onCleanup(() => mounted?.dispose());
  });
  createEffect(() => {
    const duration = props.autoHideDuration;
    if (duration == null || duration <= 0) return;
    const timer = setTimeout(() => requestClose(), duration);
    onCleanup(() => clearTimeout(timer));
  });
  const anchor = () => props.anchorOrigin as { vertical?: string; horizontal?: string } | undefined;
  return <Surface ref={(element: HTMLDivElement) => { list = element; }} class="fui-toast toasts fabric-snackbar" data-vertical={anchor()?.vertical ?? "bottom"} data-horizontal={anchor()?.horizontal ?? "center"} sx={props.sx}>
    <div ref={fallback} class="toast__card fabric-snackbar-fallback" role={props.severity === "error" ? "alert" : "status"} style={{ display: fallbackMode() ? undefined : "none" }} />
    <Show when={target()}>{element => <Portal mount={element()}>{props.children ?? props.message}</Portal>}</Show>
  </Surface>;
}
