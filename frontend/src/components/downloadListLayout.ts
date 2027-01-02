/**
 * Pure layout math for the downloads page's variable-height virtual list.
 *
 * Rows are auto-sized (long filenames, wrapped metadata, narrow windows), so
 * the list keeps a per-task measured height cache and falls back to a single
 * estimate for rows that have not been measured yet. Offsets are always
 * derived from those heights so spacers and scroll ranges match the DOM.
 */

/** Initial height estimate for rows that have never been measured. */
export const ESTIMATED_ROW_HEIGHT = 64;

export interface HeightUpdate {
  readonly taskId: string;
  readonly height: number;
}

export interface RowLayout {
  readonly taskIds: readonly string[];
  readonly heights: readonly number[];
  /** offsets[i] is the top of row i; offsets.length === heights.length. */
  readonly offsets: readonly number[];
  readonly totalHeight: number;
  readonly indexById: ReadonlyMap<string, number>;
}

export interface VirtualRange {
  readonly startIndex: number;
  readonly endIndex: number;
  readonly topSpacerHeight: number;
  readonly bottomSpacerHeight: number;
}

function normalizeHeight(raw: number | undefined, fallback: number): number {
  return raw !== undefined && Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function createRowLayout(
  taskIds: readonly string[],
  measuredHeights: ReadonlyMap<string, number>,
  estimatedHeight: number = ESTIMATED_ROW_HEIGHT,
): RowLayout {
  const fallback = Number.isFinite(estimatedHeight) && estimatedHeight > 0 ? estimatedHeight : ESTIMATED_ROW_HEIGHT;
  const heights: number[] = [];
  const offsets: number[] = [];
  const indexById = new Map<string, number>();
  let total = 0;
  for (const taskId of taskIds) {
    const height = normalizeHeight(measuredHeights.get(taskId), fallback);
    offsets.push(total);
    heights.push(height);
    indexById.set(taskId, heights.length - 1);
    total += height;
  }
  return { taskIds, heights, offsets, totalHeight: total, indexById };
}

/** First index whose row bottom is greater than `value` (i.e. not fully above it). */
function firstRowCrossingBottom(layout: RowLayout, value: number): number {
  let lo = 0;
  let hi = layout.heights.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const bottom = layout.offsets[mid]! + layout.heights[mid]!;
    if (bottom <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index whose row top is at or after `value`. */
function firstRowStartingAt(layout: RowLayout, value: number, from: number): number {
  let lo = from;
  let hi = layout.heights.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (layout.offsets[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function computeVirtualRange(
  layout: RowLayout,
  scrollTop: number,
  viewportHeight: number,
  overscanRows: number,
): VirtualRange {
  const count = layout.heights.length;
  if (count === 0) return { startIndex: 0, endIndex: 0, topSpacerHeight: 0, bottomSpacerHeight: 0 };

  const overscan = Math.max(0, Math.floor(overscanRows));
  const height = Math.max(0, viewportHeight);
  const maxScrollTop = Math.max(0, layout.totalHeight - height);
  const top = Math.max(0, Math.min(scrollTop, maxScrollTop));
  const bottom = top + height;

  const firstVisible = firstRowCrossingBottom(layout, top);
  const lastVisibleExclusive = firstRowStartingAt(layout, bottom, firstVisible);
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(count, lastVisibleExclusive + overscan);
  const topSpacerHeight = startIndex < count ? layout.offsets[startIndex]! : layout.totalHeight;
  const bottomSpacerHeight = layout.totalHeight - (endIndex < count ? layout.offsets[endIndex]! : layout.totalHeight);
  return { startIndex, endIndex, topSpacerHeight, bottomSpacerHeight };
}

/**
 * Scroll correction needed after rows above the viewport changed height.
 * Rows that intersect the viewport keep their top edge fixed, so only rows
 * entirely above `scrollTop` contribute their height delta.
 */
export function computeScrollAnchorDelta(
  layout: RowLayout,
  updates: readonly HeightUpdate[],
  scrollTop: number,
): number {
  let delta = 0;
  for (const update of updates) {
    if (!Number.isFinite(update.height) || update.height <= 0) continue;
    const index = layout.indexById.get(update.taskId);
    if (index === undefined) continue;
    const previousHeight = layout.heights[index]!;
    if (update.height === previousHeight) continue;
    const rowTop = layout.offsets[index]!;
    if (rowTop + previousHeight <= scrollTop) delta += update.height - previousHeight;
  }
  return delta;
}

/**
 * Reads query data without suspending. solid-query backs `.data` with a Solid
 * resource, so reading it while nothing has loaded triggers the route-level
 * Suspense and replaces the whole page.
 */
export function settledData<T>(query: { readonly data: T | undefined; readonly isPending?: boolean; readonly isLoading?: boolean; readonly dataUpdatedAt?: number }): T | undefined {
  if (query.isPending || query.isLoading || query.dataUpdatedAt === 0) return undefined;
  return query.data;
}
