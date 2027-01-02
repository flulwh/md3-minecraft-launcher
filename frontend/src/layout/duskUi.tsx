import { AppIcon } from "../design-system/AppIcon";
import { attachRefraction } from "../lib/liquidRefraction";
import { createEffect, createMemo, createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { InstanceDto } from "../api/types";
import { createOverlayPresence } from "../fluid/dialogIsland";
import { useHistorySessions, useInstances } from "../hooks/queries";
import { loaderLabel } from "../lib/format";
import { launchStore } from "../stores/launchStore";
import { toast } from "../stores/toastStore";
import { uiStore } from "../stores/uiStore";

/** Relative so the packaged Electron build resolves it from file://. */
export const duskImage = (name: string): string => `./images/dusk/${name}.jpg`;

export const loaderLine = (instance: InstanceDto): string =>
  [loaderLabel(instance.loader), instance.loaderVersion].filter(Boolean).join(" ");

export function pickInstance(list: InstanceDto[], selected: string | null, lastPlayed: string | null | undefined, phases: Record<string, { phase?: string } | undefined>): InstanceDto | null {
  return list.find((item) => item.id === selected)
    ?? list.find((item) => ["running", "launching", "preparing", "downloading"].includes(phases[item.id]?.phase ?? ""))
    ?? list.find((item) => item.id === lastPlayed)
    ?? list[0]
    ?? null;
}

export function useCurrentInstance() {
  const instances = useInstances();
  const history = useHistorySessions(20);
  const selected = uiStore((state) => state.currentInstanceId);
  const phases = launchStore((state) => state.byInstance);
  const current = createMemo(() => pickInstance(instances.data ?? [], selected(), history.data?.sessions?.[0]?.instanceId, phases()));
  return { instances, current, selected };
}

export async function runQuickFeature(id: string, navigate: (to: string) => void): Promise<void> {
  try {
    const { loadFeatureBody } = await import("../features/lazyFeatures");
    const { findFeature, runFeature } = await loadFeatureBody();
    const feature = findFeature(id);
    if (!feature) return;
    const outcome = await runFeature(feature, navigate);
    if (!outcome.cancelled) toast.success(outcome.message);
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "执行失败");
  }
}

export type GlyphName = "home" | "cube" | "mods" | "bag" | "gear" | "help" | "info" | "bell" | "play" | "bars";

export function Glyph(props: { name: GlyphName }): JSX.Element {
  return <AppIcon name={props.name} class="dusk-glyph" filled={props.name === "play"} />;
}

export function GrassBlock(): JSX.Element {
  return (
    <svg class="dusk-grass" viewBox="0 0 32 34" aria-hidden="true" shape-rendering="crispEdges">
      <path d="M16 1 31 8.5 16 16 1 8.5Z" fill="#7cb342" shape-rendering="auto" />
      <path d="M1 8.5 16 16v17L1 25.5Z" fill="#8a5a3a" shape-rendering="auto" />
      <path d="M31 8.5 16 16v17l15-7.5Z" fill="#66402a" shape-rendering="auto" />
      <path d="M1 8.5 16 16v5l-3-1.5v2.5l-3-1.5V17l-3-1.5V18l-3-1.5V14L1 12.5Z" fill="#5e9a32" shape-rendering="auto" />
      <path d="M31 8.5 16 16v5l3-1.5V22l3-1.5V17l3-1.5V18l3-1.5V14l3-1.5Z" fill="#4a7d28" shape-rendering="auto" />
      <g fill="#9ccc5a"><path d="m12 5 3 1.5-3 1.5-3-1.5Z" /><path d="m19 8 3 1.5-3 1.5-3-1.5Z" /><path d="m13 10.5 2 1-2 1-2-1Z" /></g>
      <g fill="#5e9a32"><path d="m17 3.5 2 1-2 1-2-1Z" /><path d="m8 8 2 1-2 1-2-1Z" /></g>
      <g fill="#a87450"><path d="m4 20 3 1.5v2.5L4 22.5Z" /><path d="m10 24 3 1.5V28l-3-1.5Z" /></g>
      <g fill="#7d5036"><path d="m20 25 3-1.5V26l-3 1.5Z" /><path d="m25 19.5 3-1.5v2.5l-3 1.5Z" /></g>
    </svg>
  );
}

/** Ref callback: only the launch control carries the light refraction. */
export function refract(el: HTMLElement): void {
  onMount(() => { if (el.classList.contains("lq-launch")) onCleanup(attachRefraction(el, 1)); });
}

export function usePopover() {
  const [open, setOpen] = createSignal(false);
  return { open, setOpen, toggle: () => setOpen((value) => !value), close: () => setOpen(false) };
}

/** Anchored panel inside its positioned parent. Closes on outside press and Escape. */
export function Popover(props: { open: boolean; onClose: () => void; class?: string; role?: "menu" | "listbox" | "group"; label: string; children: JSX.Element }): JSX.Element {
  const presence = createOverlayPresence(() => props.open);
  let panel: HTMLDivElement | undefined;
  createEffect(() => {
    if (!props.open) return;
    const host = () => panel?.parentElement;
    const onPointer = (event: MouseEvent): void => {
      if (!host()?.contains(event.target as Node)) props.onClose();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      const trigger = host()?.querySelector<HTMLElement>("[aria-expanded]");
      props.onClose();
      trigger?.focus();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    if (props.role === "menu") queueMicrotask(() => panel?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true }));
    onCleanup(() => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    });
  });
  return (
    <Show when={presence.visible()}>
      <div
        ref={(el) => { panel = el; presence.ref(el); }}
        class={`lq lq-menu dusk-pop ${props.class ?? ""}`}
        role={props.role ?? "group"}
        aria-label={props.label}
        inert={!props.open}
        aria-hidden={!props.open || undefined}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const items = [...(panel?.querySelectorAll<HTMLElement>("a, button:not(:disabled)") ?? [])];
          if (!items.length) return;
          event.preventDefault();
          const at = items.indexOf(document.activeElement as HTMLElement);
          items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        }}
      >
        {props.children}
      </div>
    </Show>
  );
}
