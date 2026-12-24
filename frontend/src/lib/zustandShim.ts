import { createRoot } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import type { Accessor } from "solid-js";

type SetState<T> = (partial: Partial<T> | ((state: T) => Partial<T> | T)) => void;
type StateCreator<T> = (set: SetState<T>, get: () => T) => T;
type Listener<T> = (state: T, prev: T) => void;

export type SelectorResult<U> = [U] extends [Function] ? U : Accessor<U>;

export interface StoreApi<T> {
  getState: () => T;
  setState: (partial: Partial<T> | ((state: T) => Partial<T> | T)) => void;
  subscribe: (listener: Listener<T>) => () => void;
}

export interface StoreHook<T> extends StoreApi<T> {
  (): T;
  <U>(selector: (state: T) => U): SelectorResult<U>;
}

interface PersistOptions<T> {
  name: string;
  partialize?: (state: T) => unknown;
}

const persistOptions = new WeakMap<object, PersistOptions<unknown>>();

export function persist<T>(initializer: StateCreator<T>, options: PersistOptions<T>): StateCreator<T> {
  const wrapped: StateCreator<T> = (set, get) => {
    const base = initializer(set, get);
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(options.name);
        if (raw) {
          const saved = JSON.parse(raw) as Record<string, unknown>;
          return { ...(base as object), ...saved } as T;
        }
      }
    } catch {
      // Ignore corrupt or unavailable storage.
    }
    return base;
  };
  persistOptions.set(wrapped as unknown as object, options as PersistOptions<unknown>);
  return wrapped;
}

export function create<T>(): (initializer: StateCreator<T>) => StoreHook<T>;
export function create<T>(initializer: StateCreator<T>): StoreHook<T>;
export function create<T>(initializer?: StateCreator<T>): unknown {
  const build = (init: StateCreator<T>): StoreHook<T> => {
    let raw!: T;
    let setter!: (partial: Partial<object>) => void;
    let proxy!: T;
    const listeners = new Set<Listener<T>>();
    // getState returns an unwrapped snapshot: reading it inside an effect must
    // not create a reactive dependency (otherwise set() from the same effect loops).
    const get = (): T => raw;
    const writePersist = (next: T) => {
      const opts = persistOptions.get(init as unknown as object);
      if (!opts) return;
      try {
        if (typeof localStorage === "undefined") return;
        const data = opts.partialize ? opts.partialize(unwrap(next)) : unwrap(next);
        localStorage.setItem(opts.name, JSON.stringify(data));
      } catch {
        // Storage quota or privacy mode: keep in-memory state working.
      }
    };
    const set: SetState<T> = (partial) => {
      const prev = raw;
      const next = typeof partial === "function" ? (partial as (s: T) => Partial<T> | T)(raw) : partial;
      if (next === raw) return;
      // Pass the partial as one object: Solid merges only top-level keys and
      // replaces nested objects wholesale (so deletions in e.g. overrides work).
      setter(next as Partial<object>);
      for (const listener of [...listeners]) listener(raw, prev);
      writePersist(raw);
    };
    const base = init(set, get);
    const [storeProxy, setStore] = createStore(base as T & object);
    proxy = storeProxy as T;
    raw = unwrap(storeProxy as object) as T;
    setter = setStore as unknown as (partial: Partial<object>) => void;
    const hook = ((selector?: (s: T) => unknown) => {
      if (!selector) return proxy;
      const selected = selector(proxy);
      if (typeof selected === "function") return selected;
      return () => selector(proxy);
    }) as StoreHook<T>;
    hook.getState = get;
    hook.setState = set;
    hook.subscribe = (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    };
    return hook;
  };
  // Stores are created at module scope, outside any component render. Give
  // each store a stable root so Solid owns its internal computations instead
  // of warning "computations created outside a createRoot or render".
  return initializer
    ? createRoot(() => build(initializer))
    : ((init: StateCreator<T>) => createRoot(() => build(init)));
}