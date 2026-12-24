import { createContext, createEffect, createSignal, createUniqueId, onCleanup, onMount, Show, splitProps, useContext, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import { FabricSurface } from "./fabric-sx";

const Surface = FabricSurface;
const cx = (...names: unknown[]) => names.filter(Boolean).join(" ");
const sxList = (...values: unknown[]) => values.flatMap(value => Array.isArray(value) ? value : [value]).filter(value => value != null);
const DialogContext = createContext<{ titleId: string }>();
const dialogStack: HTMLElement[] = [];
let originalOverflow = "";
const focusable = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('a[href],area[href],button,input,select,textarea,iframe,[contenteditable="true"],[tabindex]')).filter(el => !el.matches(':disabled,[disabled],[tabindex="-1"],input[type="hidden"]') && !el.closest('[hidden],[inert],[aria-hidden="true"]') && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden");

/** Controlled modal: Solid owns official Fabric dialog.css state attributes. */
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
    backdrop.dataset.state = "open";
    root.setAttribute("data-open", "");
    root.setAttribute("data-visible", "");
    if (!p.disableAutoFocus) (root.querySelector<HTMLElement>("[autofocus]") ?? focusable(root)[0] ?? root).focus({ preventScroll: true });
    onCleanup(() => {
      root.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
      const wasTop = topmost();
      const index = dialogStack.indexOf(root); if (index >= 0) dialogStack.splice(index, 1);
      if (!dialogStack.length) document.body.style.overflow = originalOverflow;
      if (wasTop && !p.disableRestoreFocus && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    });
  });
  const maxWidth = () => p.maxWidth === false ? "none" : ({ xs: "444px", sm: "600px", md: "900px", lg: "1200px", xl: "1536px" } as Record<string, string>)[p.maxWidth ?? "sm"] ?? p.maxWidth;
  return <Surface class={cx("fui-dialog fabric-dialog-overlay", p.class, p.className)} sx={p.sx}>
    <div ref={backdrop} class="dlg-backdrop fabric-dialog-backdrop" style={{ background: p.hideBackdrop ? "transparent" : undefined }} onClick={(event) => requestClose(event, "backdropClick")} />
    <Surface {...rest} {...p.PaperProps} as={p.PaperProps?.component ?? "div"} ref={(element: HTMLDivElement) => { root = element; }} role={p.PaperProps?.role ?? rest.role ?? "dialog"} aria-modal="true" aria-labelledby={rest["aria-label"] ? rest["aria-labelledby"] : rest["aria-labelledby"] ?? p.titleId} tabIndex={-1}
      class={cx("dlg fabric-dialog MuiDialog-paper", p.PaperProps?.class, p.PaperProps?.className)} sx={sxList({ maxWidth: maxWidth(), width: p.fullWidth ? "calc(100% - 64px)" : "auto" }, p.fullScreen ? { width: "100%", maxWidth: "none", height: "100%", margin: 0 } : undefined, p.PaperProps?.sx)}>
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

/** Solid-driven tooltip: renders children safely and positions a single CSS tooltip. */
export function Tooltip(props: { title?: JSX.Element | string; children?: JSX.Element; [key: string]: unknown }): JSX.Element {
  let trigger!: HTMLSpanElement;
  let pop!: HTMLDivElement;
  const [visible, setVisible] = createSignal(false);
  const [coords, setCoords] = createSignal({ top: 0, left: 0 });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let described: HTMLElement | undefined;
  let oldDescription: string | null = null;
  const id = `fabric-tooltip-${createUniqueId()}`;
  const side = () => String(props.placement ?? "top").startsWith("bottom") ? "bottom" : "top";
  const hasTitle = () => props.title != null && props.title !== "" && props.title !== false;
  const place = () => {
    const rect = trigger.getBoundingClientRect();
    const width = pop?.offsetWidth || 0;
    const top = side() === "bottom" ? rect.bottom + 8 : rect.top - 8;
    setCoords({ top: Math.max(4, side() === "bottom" ? top : top - 28), left: Math.max(4, Math.min(window.innerWidth - width - 4, rect.left + rect.width / 2 - width / 2)) });
  };
  const hide = () => {
    clearTimeout(timer); setVisible(false);
    if (described) { if (oldDescription === null) described.removeAttribute("aria-describedby"); else described.setAttribute("aria-describedby", oldDescription); described = undefined; }
  };
  const show = () => {
    if (!hasTitle()) return;
    clearTimeout(timer);
    if (!described) { described = trigger.querySelector<HTMLElement>("button,a,input,[tabindex]") ?? trigger; oldDescription = described.getAttribute("aria-describedby"); described.setAttribute("aria-describedby", [oldDescription, id].filter(Boolean).join(" ")); }
    setVisible(true);
    queueMicrotask(place);
  };
  const schedule = () => {
    if (!hasTitle() || props.disableHoverListener) return;
    clearTimeout(timer);
    timer = setTimeout(show, Number(props.enterDelay ?? 500));
  };
  const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") hide(); };
  onMount(() => { document.addEventListener("keydown", onEscape); window.addEventListener("resize", place); window.addEventListener("scroll", hide, true); });
  onCleanup(() => { hide(); document.removeEventListener("keydown", onEscape); window.removeEventListener("resize", place); window.removeEventListener("scroll", hide, true); });
  createEffect(() => { if (!hasTitle()) hide(); });
  return <>
    <span ref={trigger} class={cx("fabric-tooltip-trigger", props.class, props.className)}
      onPointerEnter={(event: PointerEvent) => { if (event.pointerType !== "touch") schedule(); }} onPointerLeave={hide}
      onFocusIn={() => { if (!props.disableFocusListener) show(); }} onFocusOut={hide} onPointerDown={hide}>{props.children}</span>
    <Portal><div ref={pop} id={id} class="tip fui-tooltip fabric-tooltip-pop" role="tooltip" data-side={side()} data-state={visible() ? "open" : "closed"}
      style={{ top: `${coords().top}px`, left: `${coords().left}px`, visibility: visible() ? "visible" : "hidden" }}><Show when={visible()}>{props.title}</Show></div></Portal>
  </>;
}

/** Snackbar rendered with official Fabric toast classes and Solid state. */
export function Snackbar(props: { open?: boolean; message?: JSX.Element | string; children?: JSX.Element; autoHideDuration?: number; onClose?: (event?: Event, reason?: string) => void; anchorOrigin?: unknown; sx?: unknown; severity?: string }): JSX.Element {
  return <Show when={props.open}><Portal><OpenSnackbar {...props} /></Portal></Show>;
}
function OpenSnackbar(props: any): JSX.Element {
  let closed = false;
  const requestClose = (event?: Event, reason = "timeout") => { if (!closed) { closed = true; props.onClose?.(event, reason); } };
  onCleanup(() => { closed = true; });
  createEffect(() => {
    const duration = props.autoHideDuration;
    if (duration == null || duration <= 0) return;
    const timer = setTimeout(() => requestClose(undefined, "timeout"), duration);
    onCleanup(() => clearTimeout(timer));
  });
  const anchor = () => props.anchorOrigin as { vertical?: string; horizontal?: string } | undefined;
  return <Surface class="toast fui-toast fabric-snackbar" data-vertical={anchor()?.vertical ?? "bottom"} data-horizontal={anchor()?.horizontal ?? "center"} sx={props.sx}>
    <div class="toast__card" data-kind={props.severity ?? "info"} role={props.severity === "error" ? "alert" : "status"}>
      <div class="toast__text"><div class="toast__title">{props.children ?? props.message}</div></div>
      <button class="toast__close" type="button" aria-label="关闭通知" onClick={(event) => requestClose(event, "closeButton")}>
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </div>
  </Surface>;
}
