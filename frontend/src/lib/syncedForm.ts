import { createEffect, createMemo, createSignal, on, untrack, type Accessor, type Setter } from "solid-js";

export type FormFields<T> = { [K in keyof T]: [Accessor<T[K]>, Setter<T[K]>] };

function same(a: unknown, b: unknown): boolean {
  return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Keeps form signals in step with server data field by field. Untouched fields
 * follow outside changes; fields the user edited keep their draft.
 */
export function createSyncedForm<T extends Record<string, unknown>>(
  source: Accessor<T | undefined>,
  fields: FormFields<T>,
) {
  const keys = Object.keys(fields) as (keyof T)[];
  let base: T | undefined;
  // Cached data is present before the effect copies it into the fields.
  const [synced, setSynced] = createSignal(false);
  const read = <K extends keyof T>(key: K): T[K] => untrack(fields[key][0]);
  const write = <K extends keyof T>(key: K, value: T[K]): void => {
    (fields[key][1] as (value: T[K]) => void)(value);
  };

  createEffect(on(source, (next) => {
    if (!next) return;
    const previous = base;
    base = next;
    for (const key of keys) {
      if (!previous || same(read(key), previous[key])) write(key, next[key]);
    }
    setSynced(true);
  }));

  const dirty = createMemo(() => {
    const current = source();
    return synced() && current !== undefined && keys.some((key) => !same(fields[key][0](), current[key]));
  });

  const reset = (): void => {
    const current = untrack(source);
    if (!current) return;
    base = current;
    for (const key of keys) write(key, current[key]);
  };

  return { dirty, reset };
}
