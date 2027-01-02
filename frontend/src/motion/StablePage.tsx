import { createComponent, createMemo, createRoot, createSignal, onCleanup, type Accessor, type Component, type JSX } from "solid-js";

export interface PageSource {
  page: Accessor<Component | undefined>;
  load: () => Promise<Component>;
}

/**
 * Route chunk loader that never suspends. With no Suspense boundary around a
 * page, a pending query inside it can only show that section's own loading
 * state; it can no longer swap the whole screen for a placeholder.
 */
export function pageSource(fetchPage: () => Promise<Component>): PageSource {
  // Sources are declared at module scope, so the signal is created on first use.
  let state: ReturnType<typeof createSignal<Component | undefined>> | undefined;
  const signal = () => (state ??= createRoot(() => createSignal<Component | undefined>()));
  let pending: Promise<Component> | undefined;
  return {
    page: () => signal()[0](),
    load: () => (pending ??= fetchPage().then(
      (component) => { signal()[1](() => component); return component; },
      (error: unknown) => { pending = undefined; throw error; },
    )),
  };
}

/** Fast chunk loads finish inside this window, so the placeholder never flashes. */
export const PENDING_DELAY_MS = 140;

export function StablePage(props: {
  source: PageSource;
  fallback: () => JSX.Element;
  error: (error: unknown, retry: () => void) => JSX.Element;
}): JSX.Element {
  const [slow, setSlow] = createSignal(false);
  const [failure, setFailure] = createSignal<{ error: unknown } | null>(null);
  let timer = 0;
  let disposed = false;

  const load = (): void => {
    setFailure(null);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => setSlow(true), PENDING_DELAY_MS);
    props.source.load().then(
      () => window.clearTimeout(timer),
      (error: unknown) => {
        window.clearTimeout(timer);
        if (!disposed) setFailure({ error });
      },
    );
  };
  if (!props.source.page()) load();
  onCleanup(() => { disposed = true; window.clearTimeout(timer); });

  const view = createMemo<JSX.Element>(() => {
    const page = props.source.page();
    if (page) return createComponent(page, {});
    const failed = failure();
    if (failed) return props.error(failed.error, load);
    return slow() ? props.fallback() : null;
  });
  return view as unknown as JSX.Element;
}
