import { createEffect, createUniqueId, onMount, splitProps, type JSX } from "solid-js";
type FabricValueEvent = Event & { target: { value: any; name?: string } };
import { Dynamic } from "solid-js/web";
import { FabricSurface } from "./fabric-sx";
import { Select } from "./fabric-select";
import "../components/fabricui/input.css";
import "./fabric-fields.css";
const sxList = (...values: any[]) => values.flatMap(value => Array.isArray(value) ? value : [value]).filter(value => value != null);

const Surface = FabricSurface;
const cx = (...classes: unknown[]) => classes.filter(Boolean).join(" ");
function setRef(ref: any, element: HTMLElement): void {
  if (typeof ref === "function") ref(element);
  else if (ref && typeof ref === "object") ref.current = element;
}
function call(handler: any, event: Event): void {
  if (Array.isArray(handler)) handler[0]?.(handler[1], event);
  else handler?.(event);
}

export function InputAdornment(props: any): JSX.Element {
  const [p, rest] = splitProps(props, ["position", "children", "class", "className", "sx", "disableTypography", "disablePointerEvents", "variant"]);
  return <Surface as="span" {...rest} class={cx("fui-input-adornment", `fui-input-adornment--${p.position ?? "end"}`, p.class, p.className)}
    sx={[{ pointerEvents: p.disablePointerEvents ? "none" : undefined }, ...sxList(p.sx)]}>{p.children}</Surface>;
}

export function InputBase(props: { onChange?: (event: FabricValueEvent, value: any) => void; onInput?: (event: Event) => void; onKeyDown?: (event: KeyboardEvent) => void; onBlur?: (event: FocusEvent) => void; [key: string]: any }): JSX.Element {
  let input: HTMLInputElement | HTMLTextAreaElement | undefined;
  const [p, rest] = splitProps(props, [
    "children", "class", "className", "sx", "style", "ref", "fullWidth", "size", "variant", "color",
    "InputProps", "inputProps", "inputRef", "inputComponent", "multiline", "rows", "minRows", "maxRows",
    "value", "defaultValue", "onChange", "onInput", "autoFocus", "error", "startAdornment", "endAdornment",
    "disabled", "readOnly", "required", "id", "type", "name", "placeholder", "autoComplete", "margin",
  ]);
  const native = () => ({ ...(p.InputProps?.inputProps ?? {}), ...(p.inputProps ?? {}) });
  const multiline = () => p.multiline ?? p.InputProps?.multiline;
  const rows = () => p.rows ?? native().rows ?? p.minRows ?? 3;
  const start = () => p.startAdornment ?? p.InputProps?.startAdornment;
  const end = () => p.endAdornment ?? p.InputProps?.endAdornment;
  const disabled = () => p.disabled ?? p.InputProps?.disabled ?? native().disabled;
  const invalid = () => p.error || rest["aria-invalid"] || native()["aria-invalid"];
  const controlProps = () => {
    const attrs = native();
    return {
      ...rest, ...attrs,
      id: p.id ?? attrs.id, name: p.name ?? attrs.name,
      type: multiline() ? undefined : p.type ?? attrs.type ?? "text",
      value: p.value ?? attrs.value ?? p.defaultValue ?? attrs.defaultValue,
      placeholder: p.placeholder ?? attrs.placeholder,
      disabled: disabled(), required: p.required ?? attrs.required,
      readOnly: p.readOnly ?? p.InputProps?.readOnly ?? attrs.readOnly,
      autocomplete: p.autoComplete ?? attrs.autocomplete ?? attrs.autoComplete,
      autofocus: p.autoFocus ?? attrs.autofocus ?? attrs.autoFocus,
      rows: multiline() ? rows() : undefined,
      "aria-invalid": invalid() || undefined,
      class: cx("input__el", "MuiInputBase-input", multiline() && "fabric-input-multiline", attrs.class, attrs.className),
      ref: (element: HTMLInputElement | HTMLTextAreaElement) => {
        input = element; setRef(p.inputRef, element); setRef(p.InputProps?.inputRef, element); setRef(attrs.ref, element);
      },
      onChange: undefined,
      onInput: (event: InputEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
        call(attrs.onInput, event); call(p.onInput, event);
        attrs.onChange?.(event, event.currentTarget.value);
        p.InputProps?.onChange?.(event, event.currentTarget.value);
        p.onChange?.(event as unknown as FabricValueEvent, event.currentTarget.value);
      },
    };
  };
  onMount(() => { if (p.autoFocus ?? native().autofocus ?? native().autoFocus) input?.focus(); });
  return <Surface as="div" ref={p.ref} class={cx("fui fui-input input MuiInputBase-root",
    p.fullWidth && "fabric-input-full-width", multiline() && "fabric-input-multiline-root",
    disabled() && "Mui-disabled", p.error && "Mui-error", p.class, p.className, p.InputProps?.class, p.InputProps?.className)}
    style={p.style} aria-invalid={invalid() || undefined}
    sx={[{ minWidth: 0 }, ...sxList(p.sx), ...sxList(p.InputProps?.sx)]}>
    {start()}<Dynamic component={multiline() ? "textarea" : "input"} {...controlProps()} />{end()}
  </Surface>;
}

export function TextField(props: { onChange?: (event: FabricValueEvent, value: any) => void; onKeyDown?: (event: KeyboardEvent) => void; onBlur?: (event: FocusEvent) => void; [key: string]: any }): JSX.Element {
  const generatedId = createUniqueId();
  const [p, rest] = splitProps(props, [
    "label", "helperText", "select", "children", "class", "className", "sx", "style", "ref",
    "fullWidth", "id", "InputProps", "inputProps", "InputLabelProps", "FormHelperTextProps", "SelectProps",
  ]);
  const id = () => p.id ?? p.inputProps?.id ?? `fabric-field-${generatedId}`;
  const helperId = () => p.FormHelperTextProps?.id ?? `${id()}-helper-text`;
  let helperElement: HTMLSpanElement | undefined;
  createEffect(() => { const isError = Boolean(props.error); if (helperElement) { helperElement.classList.toggle("field__error", isError); helperElement.classList.toggle("field__hint", !isError); } });
  const describedBy = () => cx(rest["aria-describedby"], p.inputProps?.["aria-describedby"], p.helperText != null && helperId()) || undefined;
  const inputProps = () => ({ ...p.inputProps, "aria-describedby": describedBy() });
  return <Surface as="div" ref={p.ref}
    class={cx("fui fui-input field MuiTextField-root", p.fullWidth && "fabric-input-full-width", p.class, p.className)}
    style={p.style} sx={[{ minWidth: 0 }, ...sxList(p.sx)]}>
    {p.label != null && <Surface as="label" {...p.InputLabelProps} for={id()} class={cx("field__label", p.InputLabelProps?.class, p.InputLabelProps?.className)} sx={p.InputLabelProps?.sx}>{p.label}{rest.required ? " *" : ""}</Surface>}
    {p.select ? <Select {...rest} {...p.SelectProps} id={id()} label={p.label} fullWidth={p.fullWidth}
      inputRef={rest.inputRef} inputProps={inputProps()} sx={p.InputProps?.sx}>{p.children}</Select>
      : <InputBase {...rest} error={props.error} id={id()} fullWidth={p.fullWidth} InputProps={p.InputProps} inputProps={inputProps()} />}
    {p.helperText != null && <Surface as="span" {...p.FormHelperTextProps} ref={(element: HTMLSpanElement) => { helperElement = element; }} id={helperId()}
        class={cx(p.FormHelperTextProps?.class, p.FormHelperTextProps?.className)}
        classList={{ "field__error": Boolean(rest.error), "field__hint": !rest.error }}
      sx={p.FormHelperTextProps?.sx}>{p.helperText}</Surface>}
  </Surface>;
}
