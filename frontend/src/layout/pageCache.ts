export const MAX_CACHED_PAGES = 6;
const STICKY_PATHS = new Set([
  "/",
  "/instances",
  "/marketplace",
  "/marketplace/search",
  "/downloads",
  "/studio",
  "/accounts",
  "/settings",
  "/help",
  "/multiplayer",
  "/versions",
]);

/** Evicts the least recently used pages. The newest path in `recency` is on screen and always stays. */
export function trimCachedPaths(paths: string[], recency: readonly string[]): string[] {
  if (paths.length <= MAX_CACHED_PAGES) return paths;
  const active = recency[recency.length - 1];
  const next = [...paths];
  const oldestFirst = [...next.filter((path) => !recency.includes(path)), ...recency]
    .filter((path) => path !== active);
  while (next.length > MAX_CACHED_PAGES) {
    const candidates = oldestFirst.filter((path) => next.includes(path));
    const victim = candidates.find((path) => !STICKY_PATHS.has(path)) ?? candidates[0];
    if (victim === undefined) break;
    next.splice(next.indexOf(victim), 1);
  }
  return next;
}
