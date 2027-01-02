import {
  createEffect, createMemo, createSignal, createUniqueId, For, onCleanup, Show, splitProps,
  type JSX,
} from "solid-js";
import { Portal } from "solid-js/web";
import { AppIcon } from "../design-system/AppIcon";
import { createOverlayPresence } from "../fluid/dialogIsland";
import { cx } from "./core";

export interface FieldShellProps {
  label?: JSX.Element;
  hint?: JSX.Element;
  error?: JSX.Element;
  required?: boolean;
  id?: string;
  class?: string;
  children: JSX.Element;
}

function FieldShell(props: FieldShellProps): JSX.Element {
  return (
    <div class={cx("field fk-field", props.class)}>
      <Show when={props.label}>
        <label class="field__label" for={props.id}>
          {props.label}
          <Show when={props.required}><span class="fk-required" aria-hidden="true">*</span></Show>
        </label>
      </Show>
      {props.children}
      <Show when={props.error}>
        <span class="field__error" role="alert">{props.error}</span>
      </Show>
      <Show when={!props.error && props.hint}>
        <span class="field__hint">{props.hint}</span>
      </Show>
    </div>
  );
}

export interface TextInputProps extends Omit<JSX.InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: JSX.Element;
  hint?: JSX.Element;
  error?: JSX.Element;
  icon?: JSX.Element;
  trailing?: JSX.Element;
  size?: "sm" | "md" | "lg";
  fullWidth?: boolean;
  ref?: HTMLInputElement | ((el: HTMLInputElement) => void);
}

export function TextInput(props: TextInputProps): JSX.Element {
  const [p, rest] = splitProps(props, [
    "label", "hint", "error", "icon", "trailing", "size", "fullWidth", "class", "id", "ref",
  ]);
  const autoId = createUniqueId();
  const id = () => p.id ?? `fk-input-${autoId}`;
  return (
    <FieldShell label={p.label} hint={p.hint} error={p.error} id={id()} class={cx(p.fullWidth && "fk-full", p.class)}>
      <Show
        when={p.icon || p.trailing}
        fallback={
          <input
            {...rest}
            id={id()}
            ref={p.ref}
            class={cx("input fui-input fk-input", `fk-input--${p.size ?? "md"}`, Boolean(p.error) && "fk-input--invalid")}
            aria-invalid={p.error ? "true" : undefined}
          />
        }
      >
        <div class={cx("input fui-input fk-input fk-input-wrap", `fk-input--${p.size ?? "md"}`, Boolean(p.error) && "fk-input--invalid")}>
          <Show when={p.icon}><span class="fk-input__icon" aria-hidden="true">{p.icon}</span></Show>
          <input
            {...rest}
            id={id()}
            ref={p.ref}
            class="input__el"
            aria-invalid={p.error ? "true" : undefined}
          />
          <Show when={p.trailing}><span class="fk-input__trailing">{p.trailing}</span></Show>
        </div>
      </Show>
    </FieldShell>
  );
}

export function SearchInput(props: {
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  label?: string;
  class?: string;
  kbd?: JSX.Element;
  autofocus?: boolean;
  size?: "sm" | "md" | "lg";
}): JSX.Element {
  let input: HTMLInputElement | undefined;
  return (
    <div class={cx("fk-search", `fk-search--${props.size ?? "md"}`, props.class)}>
      <AppIcon name="search" size={props.size === "sm" ? 16 : 18} />
      <input
        ref={input}
        type="search"
        class="fk-search__input"
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.label ?? props.placeholder ?? "搜索"}
        autofocus={props.autofocus}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
      <Show when={props.value.length > 0}>
        <button type="button" class="fk-search__clear" aria-label="清除搜索" onClick={() => { props.onInput(""); input?.focus(); }}>
          <AppIcon name="close" size={14} />
        </button>
      </Show>
      <Show when={props.kbd && props.value.length === 0}><span class="fk-search__kbd">{props.kbd}</span></Show>
    </div>
  );
}

export interface TextAreaProps extends JSX.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: JSX.Element;
  hint?: JSX.Element;
  error?: JSX.Element;
  fullWidth?: boolean;
}

export function TextArea(props: TextAreaProps): JSX.Element {
  const [p, rest] = splitProps(props, ["label", "hint", "error", "class", "id", "fullWidth"]);
  const autoId = createUniqueId();
  const id = () => p.id ?? `fk-textarea-${autoId}`;
  return (
    <FieldShell label={p.label} hint={p.hint} error={p.error} id={id()} class={cx(p.fullWidth && "fk-full", p.class)}>
      <textarea {...rest} id={id()} class={cx("input fui-input fk-input fk-textarea", Boolean(p.error) && "fk-input--invalid")} aria-invalid={p.error ? "true" : undefined} />
    </FieldShell>
  );
}

export interface SelectOption<T = string> {
  value: T;
  label: JSX.Element;
  description?: JSX.Element;
  icon?: JSX.Element;
  disabled?: boolean;
}

export interface SelectProps<T = string> {
  options: SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label?: JSX.Element;
  hint?: JSX.Element;
  placeholder?: string;
  ariaLabel: string;
  icon?: JSX.Element;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  class?: string;
  menuWidth?: number;
}

/**
 * A Fabric Kit select that stays a real listbox for keyboards and screen
 * readers. The panel is rendered into a portal so cards with `overflow: hidden`
 * never clip it; it follows the trigger on scroll and resize.
 */
export function Select<T = string>(props: SelectProps<T>): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const presence = createOverlayPresence(open);
  const [active, setActive] = createSignal(0);
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLDivElement | undefined;
  const [rect, setRect] = createSignal<{ top: number; left: number; width: number } | null>(null);
  const id = createUniqueId();

  const selected = createMemo(() => props.options.find((option) => option.value === props.value));
  const enabledIndexes = createMemo(() => props.options.map((option, index) => (option.disabled ? -1 : index)).filter((index) => index >= 0));

  const place = (): void => {
    if (!trigger) return;
    const box = trigger.getBoundingClientRect();
    const width = props.menuWidth ?? Math.max(box.width, 190);
    const spaceBelow = window.innerHeight - box.bottom;
    const height = Math.min(props.options.length * 38 + 12, 320);
    const top = spaceBelow < height + 12 ? Math.max(8, box.top - height - 6) : box.bottom + 6;
    setRect({ top, left: Math.min(box.left, window.innerWidth - width - 8), width });
  };

  const show = (): void => {
    if (props.disabled) return;
    place();
    setOpen(true);
    const current = props.options.findIndex((option) => option.value === props.value);
    setActive(current >= 0 ? current : enabledIndexes()[0] ?? 0);
  };
  const hide = (): void => { setOpen(false); };

  createEffect(() => {
    if (!open()) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (trigger?.contains(target) || panel?.contains(target)) return;
      hide();
    };
    const onScroll = () => place();
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); hide(); trigger?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    onCleanup(() => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
    });
  });

  const move = (delta: number): void => {
    const list = enabledIndexes();
    if (!list.length) return;
    const at = list.indexOf(active());
    setActive(list[(at + delta + list.length) % list.length]!);
  };

  const choose = (option: SelectOption<T>): void => {
    if (option.disabled) return;
    props.onChange(option.value);
    hide();
    trigger?.focus();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (props.disabled) return;
    if (!open()) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
    else if (event.key === "Home") { event.preventDefault(); setActive(enabledIndexes()[0] ?? 0); }
    else if (event.key === "End") { event.preventDefault(); setActive(enabledIndexes().at(-1) ?? 0); }
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const option = props.options[active()];
      if (option) choose(option);
    }
  };

  return (
    <FieldShell label={props.label} hint={props.hint} class={cx("fk-select-field", props.class)}>
      <button
        ref={trigger}
        type="button"
        class={cx("fk-select__trigger", `fk-select--${props.size ?? "md"}`, open() && "is-open")}
        role="combobox"
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls={`${id}-listbox`}
        disabled={props.disabled}
        onClick={() => (open() ? hide() : show())}
        onKeyDown={onKeyDown}
      >
        <Show when={props.icon}><span class="fk-select__icon" aria-hidden="true">{props.icon}</span></Show>
        <span class={cx("fk-select__value", !selected() && "is-placeholder")}>
          {selected()?.label ?? props.placeholder ?? "请选择"}
        </span>
        <AppIcon name="expand_more" size={15} class="fk-select__chevron" />
      </button>
      <Portal>
        <Show when={presence.visible() && rect()}>
          <div
            ref={el => { panel = el; presence.ref(el); }}
            inert={!open()}
            aria-hidden={!open() || undefined}
            id={`${id}-listbox`}
            class="fk-select__panel"
            role="listbox"
            aria-label={props.ariaLabel}
            style={{ top: `${rect()!.top}px`, left: `${rect()!.left}px`, width: `${rect()!.width}px` }}
          >
            <For each={props.options}>
              {(option, index) => (
                <div
                  id={`${id}-option-${index()}`}
                  role="option"
                  class={cx(
                    "fk-select__option",
                    option.value === props.value && "is-selected",
                    index() === active() && "is-active",
                    option.disabled && "is-disabled",
                  )}
                  aria-selected={option.value === props.value}
                  aria-disabled={option.disabled}
                  onMouseEnter={() => !option.disabled && setActive(index())}
                  onClick={() => choose(option)}
                >
                  <Show when={option.icon}><span class="fk-select__option-icon" aria-hidden="true">{option.icon}</span></Show>
                  <span class="fk-select__option-text">
                    <span>{option.label}</span>
                    <Show when={option.description}><small>{option.description}</small></Show>
                  </span>
                  <Show when={option.value === props.value}><AppIcon name="check" size={15} class="fk-select__check" /></Show>
                </div>
              )}
            </For>
          </div>
        </Show>
      </Portal>
    </FieldShell>
  );
}

export function Switch(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: JSX.Element;
  description?: JSX.Element;
  ariaLabel?: string;
  disabled?: boolean;
  class?: string;
}): JSX.Element {
  const toggle = (): void => {
    if (!props.disabled) props.onChange(!props.checked);
  };
  return (
    <div
      class={cx("fk-switch-row", props.disabled && "is-disabled", props.class)}
      data-switch-row=""
      onClick={(event) => {
        if ((event.target as HTMLElement).closest(".switch")) return;
        toggle();
      }}
    >
      <Show when={props.label || props.description}>
        <span class="fk-switch-row__text">
          <Show when={props.label}><span class="fk-switch-row__label">{props.label}</span></Show>
          <Show when={props.description}><span class="fk-switch-row__desc">{props.description}</span></Show>
        </span>
      </Show>
      <button
        type="button"
        class="fui fui-switch switch"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.ariaLabel ?? (typeof props.label === "string" ? props.label : undefined)}
        disabled={props.disabled}
        onClick={(event) => { event.stopPropagation(); toggle(); }}
      >
        <span class="switch__knob" />
      </button>
    </div>
  );
}

export function Checkbox(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: JSX.Element;
  description?: JSX.Element;
  disabled?: boolean;
  class?: string;
}): JSX.Element {
  return (
    <label class={cx("fk-check-row", props.disabled && "is-disabled", props.class)}>
      <span class="fui fui-checkbox gc">
        <input
          class="gc__input"
          type="checkbox"
          checked={props.checked}
          disabled={props.disabled}
          onChange={(event) => props.onChange(event.currentTarget.checked)}
        />
        <span class="gc__box"><span class="gc__ink" /></span>
        <svg class="gc__tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5 14L8.5 17.5L19 6.5" /></svg>
        <span class="gc__dash" />
      </span>
      <span class="fk-check-row__text">
        <span>{props.label}</span>
        <Show when={props.description}><small>{props.description}</small></Show>
      </span>
    </label>
  );
}

export function Slider(props: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  label?: JSX.Element;
  hint?: JSX.Element;
  format?: (value: number) => string;
  marks?: number[];
  disabled?: boolean;
  class?: string;
}): JSX.Element {
  const min = () => props.min ?? 0;
  const max = () => props.max ?? 100;
  const fraction = () => Math.max(0, Math.min(1, (props.value - min()) / (max() - min() || 1)));
  const label = () => (props.format ?? String)(props.value);
  const markAt = (mark: number) => Math.max(0, Math.min(1, (mark - min()) / (max() - min() || 1)));
  return (
    <div class={cx("fk-slider", props.class, props.disabled && "is-disabled")}>
      <Show when={props.label || true}>
        <div class="fk-slider__head">
          <span class="fk-slider__label">{props.label}</span>
          <output class="fk-slider__value">{label()}</output>
        </div>
      </Show>
      <div class="fk-slider__track-wrap">
        <span class="fk-slider__track" aria-hidden="true">
          <span class="fk-slider__fill" style={{ transform: `scaleX(${fraction()})` }} />
          <span class="fk-slider__position" style={{ transform: `translateX(${fraction() * 100}%)` }}>
            <span class="fk-slider__thumb" />
          </span>
        </span>
        <input
          type="range"
          class="fk-slider__input"
          min={min()}
          max={max()}
          step={props.step ?? 1}
          value={props.value}
          disabled={props.disabled}
          aria-label={typeof props.label === "string" ? props.label : undefined}
          aria-valuetext={label()}
          onInput={(event) => props.onChange(Number(event.currentTarget.value))}
        />
      </div>
      <Show when={props.marks && props.marks.length > 0}>
        <div class="fk-slider__marks" aria-hidden="true">
          <For each={props.marks}>{(mark) => <span style={{ left: `${markAt(mark) * 100}%`, transform: `translateX(${markAt(mark) < 0.08 ? 0 : markAt(mark) > 0.92 ? -100 : -50}%)` }}>{mark >= 1024 && mark % 1024 === 0 ? `${mark / 1024}G` : String(mark)}</span>}</For>
        </div>
      </Show>
      <Show when={props.hint}><span class="field__hint">{props.hint}</span></Show>
    </div>
  );
}

export interface SegmentedOption<T = string> {
  value: T;
  label: JSX.Element;
  icon?: JSX.Element;
}

export function Segmented<T = string>(props: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  class?: string;
}): JSX.Element {
  return (
    <div class={cx("fk-segmented", props.size === "sm" && "fk-segmented--sm", props.class)} role="group" aria-label={props.ariaLabel}>
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            class="fk-segmented__option"
            aria-pressed={props.value === option.value}
            onClick={() => props.onChange(option.value)}
          >
            <Show when={option.icon}><span aria-hidden="true">{option.icon}</span></Show>
            <span>{option.label}</span>
          </button>
        )}
      </For>
    </div>
  );
}

export function ChipToggle(props: {
  active: boolean;
  onClick: () => void;
  children: JSX.Element;
  icon?: JSX.Element;
  disabled?: boolean;
  title?: string;
  class?: string;
}): JSX.Element {
  return (
    <button
      type="button"
      class={cx("fk-chip", props.active && "is-active", props.class)}
      aria-pressed={props.active}
      disabled={props.disabled}
      title={props.title}
      onClick={() => props.onClick()}
    >
      <Show when={props.icon}><span class="fk-chip__icon" aria-hidden="true">{props.icon}</span></Show>
      {props.children}
    </button>
  );
}

export function FileDrop(props: {
  accept?: string;
  onFile: (file: File) => void;
  label?: JSX.Element;
  hint?: JSX.Element;
  disabled?: boolean;
  class?: string;
}): JSX.Element {
  const [dragging, setDragging] = createSignal(false);
  const [name, setName] = createSignal<string | null>(null);
  let input: HTMLInputElement | undefined;
  const accept = (file: File | undefined): void => {
    if (!file || props.disabled) return;
    setName(file.name);
    props.onFile(file);
  };
  return (
    <div
      class={cx("fk-drop", dragging() && "is-dragging", props.disabled && "is-disabled", props.class)}
      onDragOver={(event) => { event.preventDefault(); if (!props.disabled) setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        accept(event.dataTransfer?.files?.[0]);
      }}
      onClick={() => !props.disabled && input?.click()}
      role="button"
      tabIndex={props.disabled ? undefined : 0}
      onKeyDown={(event) => {
        if (!props.disabled && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          input?.click();
        }
      }}
    >
      <input
        ref={input}
        type="file"
        class="fk-drop__input"
        accept={props.accept}
        disabled={props.disabled}
        onChange={(event) => accept(event.currentTarget.files?.[0])}
      />
      <span class="fk-drop__icon" aria-hidden="true"><AppIcon name="upload_file" size={22} /></span>
      <span class="fk-drop__label">{name() ?? props.label ?? "点击选择文件，或拖放到这里"}</span>
      <Show when={props.hint}><span class="fk-drop__hint">{props.hint}</span></Show>
    </div>
  );
}
