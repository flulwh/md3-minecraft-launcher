import { createContext, createSignal, useContext, type Accessor } from "solid-js";

export interface KeepAlivePageValue {
  path: string;
  active: Accessor<boolean>;
}

export const KeepAlivePageContext = createContext<KeepAlivePageValue>();

/** True while this cached page is the visible route. Pages outside the cache stay active. */
export function usePageActive(): Accessor<boolean> {
  const page = useContext(KeepAlivePageContext);
  return () => page?.active() ?? true;
}

/** Replaces a document-wide :has() selector for the floating memory banner. */
export const [settingsNavVisible, setSettingsNavVisible] = createSignal(false);
