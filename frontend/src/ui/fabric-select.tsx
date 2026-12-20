import { createContext, createMemo, createSignal, createEffect, onCleanup, onMount, useContext, type JSX } from "solid-js";
type FabricValueEvent = Event & { target: { value: any; name?: string } };
import { FabricSurface } from "./fabric-sx";
import { Select as SelectEngine } from "../lib/fabricui/select-engine";
import { mount } from "../lib/fabricui/mount";
import "../components/fabricui/select.css";

type SelectOption = { value: unknown; label: string; disabled: boolean; element: HTMLOptionElement };
type SelectScope = { token: true };
const SelectContext = createContext<SelectScope>();

/** Fabric select wrapper retaining the legacy SUID Select / MenuItem contract. */
export function Select<T = string>(props: { onChange?: (event: FabricValueEvent, value: any) => void; [key: string]: any }): JSX.Element {
  let root!: HTMLDivElement;
  let declarations!: HTMLSelectElement;
  let trigger!: HTMLButtonElement;
  let list!: HTMLUListElement;
  let body!: HTMLDivElement;
  let panel!: HTMLDivElement;
  let liveMount: ReturnType<typeof mount> | undefined;
  let listenerController: AbortController | undefined;
  let observer: MutationObserver | undefined;
  let openObserver: MutationObserver | undefined;
  let mouseOpened = false;
  let rebuildQueued = false;
  const [optionsRevision, setOptionsRevision] = createSignal(0);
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
  const selectedOption = () => options().find((option) => String(option.value) === String(props.value ?? selected()));
  const shownValue = () => {
    const option = selectedOption();
    return props.renderValue ? props.renderValue(option?.value ?? props.value ?? selected()) : option?.label ?? "";
  };
  const syncPortal = (forceRestore = false) => {
    if (!forceRestore && root?.hasAttribute("data-open")) {
      if (body.parentElement !== document.body) document.body.append(body);
      const rect = trigger.getBoundingClientRect();
      Object.assign(body.style, { position: "fixed", top: `${rect.bottom}px`, left: `${rect.left}px`, width: `${rect.width}px`, zIndex: "1400", visibility: "visible", marginTop: "0" });
      body.dataset.portal = "";
    } else if (body.parentElement !== panel) {
      panel.append(body);
      body.removeAttribute("data-portal");
      body.style.position = ""; body.style.top = ""; body.style.left = ""; body.style.width = ""; body.style.zIndex = ""; body.style.visibility = ""; body.style.marginTop = "";
    }
  };
  const updatePortal = () => syncPortal();

  const startEngine = () => {
    if (!root || !declarations) return;
    liveMount?.dispose();
    listenerController?.abort();
    list.replaceChildren();
    const all = options();
    const enabled = all.map((option, index) => ({ option, index })).filter(({ option }) => !option.disabled);
    if (props.value == null && selected() == null && enabled[0]) setSelected(enabled[0].option.value);
    const internalToOption = new Map(enabled.map(({ option, index }) => [`fabric-option-${index}`, option]));
    const instanceMount = mount(() => new SelectEngine(root, {
      options: enabled.map(({ option }, index) => ({ value: `fabric-option-${all.indexOf(option)}`, label: option.label })),
      value: (() => {
        const current = all.findIndex((option) => String(option.value) === String(props.value ?? selected()));
        return internalToOption.has(`fabric-option-${current}`) ? `fabric-option-${current}` : enabled[0] ? `fabric-option-${all.indexOf(enabled[0].option)}` : undefined;
      })(),
      onChange: (key: string) => {
        const option = internalToOption.get(key);
        if (!option) return;
        setSelected(option.value);
        props.onChange?.({ target: { value: option.value, name: props.name } } as FabricValueEvent, option.value);
      },
    }));
    liveMount = instanceMount;

    // Reinsert disabled rows in declaration order. The engine indexes only enabled rows,
    // which makes arrow navigation, typeahead and activation skip disabled choices.
    const engineRows = new Map(Array.from(list.querySelectorAll<HTMLElement>(".sel__option")).map((row) => [row.dataset.value, row]));
    list.replaceChildren();
    all.forEach((option, index) => {
      if (option.disabled) {
        const row = document.createElement("li");
        row.className = "sel__option-disabled";
        row.textContent = option.label;
        row.setAttribute("role", "option");
        row.setAttribute("aria-disabled", "true");
        row.style.opacity = ".45";
        row.style.cursor = "not-allowed";
        list.append(row);
      } else {
        const row = engineRows.get(`fabric-option-${index}`);
        if (row) list.append(row);
      }
    });
    instanceMount.instance.setValue((() => {
      const current = all.findIndex((option) => String(option.value) === String(props.value ?? selected()));
      return internalToOption.has(`fabric-option-${current}`) ? `fabric-option-${current}` : enabled[0] ? `fabric-option-${all.indexOf(enabled[0].option)}` : undefined;
    })());
    listenerController = new AbortController();
    const ignoreDisabled = (event: Event) => {
      if ((event.target as Element).closest('[aria-disabled="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    list.addEventListener("click", ignoreDisabled, { capture: true, signal: listenerController.signal });
    list.addEventListener("pointermove", ignoreDisabled, { capture: true, signal: listenerController.signal });
    list.addEventListener("keydown", (event) => {
      if (!enabled.length && event.key !== "Escape" && event.key !== "Tab") {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, { capture: true, signal: listenerController.signal });
    trigger.addEventListener("mousedown", (event) => {
      if (!props.disabled) { event.preventDefault(); mouseOpened = true; instanceMount.instance.open(); }
    }, { signal: listenerController.signal });
    // A real pointer sequence emits click after mousedown. The mousedown already opened
    // the menu, so swallow that click instead of toggling it shut.
    trigger.addEventListener("click", (event) => {
      if (mouseOpened) { mouseOpened = false; event.preventDefault(); event.stopImmediatePropagation(); }
    }, { capture: true, signal: listenerController.signal });
    if (props.disabled) trigger.disabled = true;
  };

  onMount(() => {
    setOptionsRevision((revision) => revision + 1);
    startEngine();
    observer = new MutationObserver(() => {
      if (rebuildQueued) return;
      rebuildQueued = true;
      queueMicrotask(() => { setOptionsRevision((revision) => revision + 1); rebuildQueued = false; startEngine(); });
    });
    observer.observe(declarations, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled", "value", "label"] });
    openObserver = new MutationObserver(updatePortal);
    openObserver.observe(root, { attributes: true, attributeFilter: ["data-open"] });
    body.addEventListener("pointerdown", (event) => event.stopPropagation());
    if (props.autoFocus) trigger.focus();
    window.addEventListener("resize", updatePortal);
    window.addEventListener("scroll", updatePortal, true);
  });
  createEffect(() => {
    const value = props.value ?? selected();
    const all = options();
    if (!liveMount) return;
    const current = all.findIndex((option) => String(option.value) === String(value));
    const enabled = all.find((option) => !option.disabled);
    liveMount.instance.setValue(current >= 0 && !all[current]?.disabled ? `fabric-option-${current}` : enabled ? `fabric-option-${all.indexOf(enabled)}` : undefined);
  });
  onCleanup(() => { observer?.disconnect(); openObserver?.disconnect(); listenerController?.abort(); syncPortal(true); window.removeEventListener("resize", updatePortal); window.removeEventListener("scroll", updatePortal, true); liveMount?.dispose(); });

  return (
    <FabricSurface sx={props.sx}>
      <SelectContext.Provider value={{ token: true }}>
      <div class={`fui-select sel${props.error ? " Mui-error" : ""}${props.class ? ` ${props.class}` : props.className ? ` ${props.className}` : ""}`} ref={root} style={{ width: "100%", "min-width": 0 }}>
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
              aria-expanded="false"
              aria-invalid={props["aria-invalid"] ?? (props.error || undefined)}
              aria-describedby={props["aria-describedby"] ?? props.inputProps?.["aria-describedby"]}
              disabled={props.disabled}
              {...props.inputProps}
              {...props.SelectDisplayProps}
            >
              <span class="sel__value"><span>{shownValue()}</span></span>
              <span class="sel__chevron" aria-hidden="true">⌄</span>
            </button>
            <div class="sel__body" ref={body}>
              <div class="sel__inner" inert>
                <ul class="sel__list" role="listbox" tabindex="-1" ref={list} />
              </div>
              <div class="sel__cloth"><canvas /></div>
            </div>
          </div>
          <span data-value aria-hidden="true" style={{ display: "none" }} />
          <select ref={declarations} aria-hidden="true" tabindex="-1" style={{ display: "none" }} value={String(props.value ?? selected() ?? "")}>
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
