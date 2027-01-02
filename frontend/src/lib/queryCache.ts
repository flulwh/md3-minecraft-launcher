import type { QueryClient } from "@tanstack/solid-query";

/** Shared cache handle for imperative code; kept apart from `actions` so it has no dependencies. */
let client: QueryClient | null = null;

export function bindQueryCache(qc: QueryClient | null): void {
  client = qc;
}

export function getQueryCache(): QueryClient | null {
  return client;
}
