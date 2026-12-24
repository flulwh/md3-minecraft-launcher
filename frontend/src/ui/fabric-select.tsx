import { createContext, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, useContext, type JSX } from "solid-js";
type FabricValueEvent = Event & { target: { value: any; name?: string } };
import { FabricSurface } from "./fabric-sx";

type SelectOption = { value: unknown; label: string; disabled: boolean; element: HTMLOptionElement };
type SelectScope = { token: true };
const SelectContext = createContext<SelectScope>();

/** Fabric select driven by Solid state + official select.css; no canvas/JS engine is mounted. */
export function Select<T = string>(props: { onChange?: (event: FabricValueEvent, value: any) => void; [key: string]: any }): JSX.Element {
  let root!: HTMLDivElement;
  let declarations!: HTMLSelectElement;
  let trigger!: HTMLButtonElement;
  let body!: HTMLDivElement;
  let panel!: HTMLDivElement;
  const [optionsRevision, setOptionsRevision] = createSignal(0);
  const [open, setOpen] = createSignal(false);
  const [active, setActive] = createSignal<number>(-1);
  const [selected, setSelected] = createSignal<unknown>(props.value ?? props.defaultValue);
  const options = createMemo(() => {
    optionsRevision();
    return Array.from(declarations?.options ?? []).map((element) => ({
      value: (element as HTMLOptionElement & { __fabricValue?: unknown }).__fabricValue ?? element.value,
      label: element.textContent?.trim() ?? element.label ?? element.value,
      disabled: element.disabled,
      element,
    } as SelectOption));
  });
  const current = () => props.value ?? selected();
  const selectedIndex = () => options().findIndex((option) => String(option.value) === String(current()));
  const selectedOption = () => options()[selectedIndex()];
  const shownValue = () => {
    const option = selectedOption();
    return props.renderValue ? props.renderValue(option?.value ?? current()) : option?.label ?? "";
  };
  const enabledIndices = () => options().map((o, i) => o.disabled ? -1 : i).filter(i => i >= 0);
  const syncPortal = (forceRestore = false) => {
    if (!forceRestore && open() && root) {
      if (body.parentElement !== document.body) document.body.append(body);
      const rect = trigger.getBoundingClientRect();
      Object.assign(body.style, { position: "fixed", top: `${rect.bottom}px`, left: `${rect.left}px`, width: `${rect.width}px`, zIndex: "1400", visibility: "visible", marginTop: "0" });
      body.dataset.portal = "";
    } else if (panel && body.parentElement !== panel) {
      panel.append(body);
      body.removeAttribute("data-portal");
      body.style.position = ""; body.style.top = ""; body.style.left = ""; body.style.width = ""; body.style.zIndex = ""; body.style.visibility = ""; body.style.marginTop = "";
    }
  };
  const pick = (index: number) => {
    const option = options()[index];
    if (!option || option.disabled) return;
    setSelected(option.value);
    setOpen(false);
    setActive(-1);
    trigger.focus({ preventScroll: true });
    props.onChange?.({ target: { value: option.value, name: props.name } } as FabricValueEvent, option.value);
  };
  const firstEnabled = () => {
    const idx = selectedIndex();
    return idx >= 0 && !options()[idx]?.disabled ? idx : enabledIndices()[0] ?? -1;
  };
  const show = () => {
    if (props.disabled || open()) return;
    setActive(firstEnabled());
    setOpen(true);
    syncPortal();
  };
  const close = () => { setOpen(false); setActive(-1); syncPortal(true); };
  const move = (delta: number) => {
    const enabled = enabledIndices();
    if (!enabled.length) return;
    const pos = enabled.indexOf(active());
    const next = pos < 0 ? enabled[delta > 0 ? 0 : enabled.length - 1]! : enabled[(pos + delta + enabled.length) % enabled.length]!;
    setActive(next);
  };
  const onDocumentPointer = (event: PointerEvent) => {
    if (open() && root && !root.contains(event.target as Node) && !body.contains(event.target as Node)) close();
  };
  const onDocumentKey = (event: KeyboardEvent) => { if (open() && event.key === "Escape") { event.preventDefault(); close(); } };
  let mouseOpened = false;
  let rebuildQueued = false;
  let observer: MutationObserver | undefined;
  onMount(() => {
    setOptionsRevision((revision) => revision + 1);
    if (props.value == null && selected() == null) { const first = enabledIndices()[0]; if (first !== undefined) setSelected(options()[first]?.value); }
    observer = new MutationObserver(() => {
      if (rebuildQueued) return;
      rebuildQueued = true;
      queueMicrotask(() => { setOptionsRevision((revision) => revision + 1); rebuildQueued = false; });
    });
    observer.observe(declarations, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled", "value", "label"] });
    body.addEventListener("pointerdown", (event) => event.stopPropagation());
    document.addEventListener("pointerdown", onDocumentPointer);
    document.addEventListener("keydown", onDocumentKey);
    if (props.autoFocus) trigger.focus();
  });
  onCleanup(() => { observer?.disconnect(); syncPortal(true); document.removeEventListener("pointerdown", onDocumentPointer); document.removeEventListener("keydown", onDocumentKey); });
  createEffect(() => { if (open()) syncPortal(); });
  createEffect(() => { const _ = props.value; setSelected(props.value ?? selected()); });

  return (
    <FabricSurface sx={props.sx}>
      <SelectContext.Provider value={{ token: true }}>
      <div class={`fui-select sel${props.error ? " Mui-error" : ""}${props.class ? ` ${props.class}` : props.className ? ` ${props.className}` : ""}`} ref={root} data-open={open() ? "" : undefined} data-visible={open() ? "" : undefined} style={{ width: "100%", "min-width": 0 }}>
          <div class="sel__panel" ref={panel}>
            <button
              ref={(element) => {
                trigger = element;
                if (typeof props.inputRef === "function") props.inputRef(element);
                else if (props.inputRef && typeof props.inputRef === "object") props.inputRef.current = element;
              }}
              type="button"
              class="sel__trigger"
              id={props.id}
              role={props.SelectDisplayProps?.role ?? "combobox"}
              aria-label={props["aria-label"] ?? props.inputProps?.["aria-label"] ?? props.SelectDisplayProps?.["aria-label"] ?? props.label}
              aria-haspopup="listbox"
              aria-expanded={open()}
              aria-activedescendant={open() && active() >= 0 ? `${props.id ?? "fabric-sel"}-opt-${active()}` : undefined}
              aria-invalid={props["aria-invalid"] ?? (props.error || undefined)}
              aria-describedby={props["aria-describedby"] ?? props.inputProps?.["aria-describedby"]}
              disabled={props.disabled}
              {...props.inputProps}
              {...props.SelectDisplayProps}
              onMouseDown={(event: MouseEvent) => { if (!props.disabled) { event.preventDefault(); mouseOpened = true; show(); } }}
              onClick={(event: MouseEvent) => { if (mouseOpened) { mouseOpened = false; event.preventDefault(); event.stopImmediatePropagation(); return; } open() ? close() : show(); }}
              onKeyDown={(event: KeyboardEvent) => {
                props.inputProps?.onKeyDown?.(event); props.SelectDisplayProps?.onKeyDown?.(event);
                if (event.defaultPrevented || props.disabled) return;
                if (!open() && ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) { event.preventDefault(); show(); }
                else if (open()) {
                  if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
                  else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
                  else if (event.key === "Home") { event.preventDefault(); setActive(enabledIndices()[0] ?? -1); }
                  else if (event.key === "End") { event.preventDefault(); setActive(enabledIndices().at(-1) ?? -1); }
                  else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (active() >= 0) pick(active()); }
                  else if (event.key === "Escape") { event.preventDefault(); close(); }
                  else if (event.key === "Tab") close();
                }
              }}
            >
              <span class="sel__value"><span>{shownValue()}</span></span>
              <span class="sel__chevron" aria-hidden="true">⌄</span>
            </button>
            <div class="sel__body" ref={body}>
              <div class="sel__inner">
                <ul class="sel__list" role="listbox" tabindex="-1">
                  <For each={options()}>{(option, index) => (
                    <li
                      id={`${props.id ?? "fabric-sel"}-opt-${index()}`}
                      class="sel__option-disabled"
                      role="option"
                      aria-disabled={option.disabled ? "true" : undefined}
                      aria-selected={String(option.value) === String(current()) ? "true" : undefined}
                      data-active={open() && active() === index() ? "" : undefined}
                      onClick={() => { if (!option.disabled) pick(index()); }}
                      onPointerMove={() => { if (!option.disabled && open()) setActive(index()); }}
                    ><span class="sel__option-label">{option.label}</span></li>
                  )}</For>
                </ul>
              </div>
            </div>
          </div>
          <span data-value aria-hidden="true" style={{ display: "none" }} />
          <select ref={declarations} aria-hidden="true" tabindex="-1" style={{ display: "none" }} value={String(current() ?? "")}>
            {props.children}
          </select>
        </div>
      </SelectContext.Provider>
    </FabricSurface>
  );
}

/** MenuItem doubles as a hidden option declaration inside Select and stays a menu item elsewhere. */
export function MenuItem(props: any): JSX.Element {
  const inSelect = useContext(SelectContext);
  if (inSelect) {
    let element: HTMLOptionElement | undefined;
    createEffect(() => { if (element) (element as HTMLOptionElement & { __fabricValue?: unknown }).__fabricValue = props.value; });
    return (
      <option
        ref={(node) => { element = node; if (node) (node as HTMLOptionElement & { __fabricValue?: unknown }).__fabricValue = props.value; }}
        value={props.value == null ? "" : String(props.value)}
        disabled={props.disabled}
        label={typeof props.children === "string" ? props.children : undefined}
      >{props.children}</option>
    );
  }
  return <button {...props} type="button" role="menuitem" class={props.class ?? props.className} onClick={(event) => { props.onClick?.(event); props.onClose?.(); }}>{props.children}</button>;
}
