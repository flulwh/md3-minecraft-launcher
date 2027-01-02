type Undici = typeof import("undici");

let loaded: Undici | null = null;

/** Loads undici on first network use so it stays off the startup path. */
export function loadUndici(): Undici {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  loaded ??= require("undici") as Undici;
  return loaded;
}

export const lazyRequest: Undici["request"] = (url, opts) => loadUndici().request(url, opts);
