import { createComponent, createEffect, createMemo, createSignal, type Component, type JSX } from "solid-js";
import { toast } from "../stores/toastStore";

export interface Deferred<P extends Record<string, any>> {
  (props: P & { when: boolean }): JSX.Element;
  preload: () => Promise<Component<P>>;
}

/**
 * Loads a component the first time `when` turns true and keeps it mounted
 * afterwards, so exit animations and internal state behave as before.
 * It avoids Suspense so loading never hides the surrounding page.
 */
export function deferred<P extends Record<string, any>>(load: () => Promise<Component<P>>): Deferred<P> {
  const [loaded, setLoaded] = createSignal<Component<P>>();
  let pending: Promise<Component<P>> | undefined;
  const preload = (): Promise<Component<P>> => {
    pending ??= load().then(
      (component) => {
        setLoaded(() => component);
        return component;
      },
      (error: unknown) => {
        pending = undefined;
        throw error;
      },
    );
    return pending;
  };

  const Host = (props: P & { when: boolean }): JSX.Element => {
    const wanted = createMemo<boolean>((previous) => previous || props.when, false);
    createEffect(() => {
      if (!props.when || loaded()) return;
      preload().catch(() => toast.error("界面加载失败，请重试"));
    });
    const view = createMemo(() => {
      const component = wanted() ? loaded() : undefined;
      return component ? createComponent(component, props) : null;
    });
    return view as unknown as JSX.Element;
  };
  return Object.assign(Host, { preload });
}

export function warm(...items: Array<{ preload: () => Promise<unknown> }>): void {
  for (const item of items) item.preload().catch(() => undefined);
}
