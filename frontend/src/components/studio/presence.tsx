import { Show, createEffect, createMemo, createSignal, on, onCleanup, type Accessor, type JSX } from "solid-js";
import { motionAllows, motionDuration } from "../../fluid/prefs";

/** Matches the exit animation in polish/studio.css. */
const EXIT_MS = 160;

/** Keeps the last non-null value so dialog copy stays intact while it fades out. */
export function retained<T>(source: Accessor<T | null>): Accessor<T | null> {
  return createMemo<T | null>((previous) => source() ?? previous, null);
}

/** Like <Show>, but lets the content fade out before it unmounts. */
export function Presence(props: { when: unknown; class?: string; children: JSX.Element }): JSX.Element {
  const wanted = createMemo(() => Boolean(props.when));
  const [mounted, setMounted] = createSignal(wanted());
  createEffect(on(wanted, (open) => {
    if (open || !motionAllows()) {
      setMounted(open);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), motionDuration(EXIT_MS));
    onCleanup(() => window.clearTimeout(timer));
  }, { defer: true }));
  return (
    <Show when={mounted()}>
      <div class={`studio-presence ${props.class ?? ""}`} data-leaving={wanted() ? undefined : ""} inert={wanted() ? undefined : true}>
        {props.children}
      </div>
    </Show>
  );
}
