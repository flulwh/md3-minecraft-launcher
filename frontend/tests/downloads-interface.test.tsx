// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route } from "@solidjs/router";
import { DownloadsPage } from "../src/pages/DownloadsPage";
import {
  ESTIMATED_ROW_HEIGHT,
  computeScrollAnchorDelta,
  computeVirtualRange,
  createRowLayout,
} from "../src/components/downloadListLayout";

const query = vi.hoisted(() => ({
  available: true,
  tasks: [
    { taskId: "one", kind: "asset", dest: "/active.jar", status: "downloading", receivedBytes: 1, totalBytes: 2, progressPct: 50, speedBps: 1024, etaSec: 1 },
    { taskId: "two", kind: "asset", dest: "/finished.jar", status: "completed", receivedBytes: 2, totalBytes: 2, progressPct: 100, speedBps: 0, etaSec: null },
    { taskId: "three", kind: "asset", dest: "/cancelled.jar", status: "cancelled", receivedBytes: 1, totalBytes: 2, progressPct: 50, speedBps: 0, etaSec: null },
  ],
}));
const initialTasks = query.tasks;
vi.mock("../src/hooks/queries", () => ({
  useDownloads: () => ({
    data: query.available ? {
      stats: { active: 1, queued: 0, aggregateSpeedBps: 1024, completedTotal: 1, failedTotal: 0 },
      tasks: query.tasks,
    } : undefined,
    isLoading: !query.available, error: null, refetch: vi.fn(),
  }),
  useInstances: () => ({ data: [] }),
  useDownloadControl: () => ({ mutate: vi.fn() }),
}));
afterEach(() => {
  cleanup();
  query.available = true;
  query.tasks = initialTasks;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// @solidjs/testing-library's own `location` option hangs in this jsdom/Node environment (lazy import never resolves),
// so wrap in MemoryRouter + a catch-all Route directly.
function renderRouted(ui: () => any) {
  return render(() => <MemoryRouter><Route path="*" component={ui} /></MemoryRouter>);
}

describe("download center", () => {
  it("shows finished history by default and lets the user narrow the list", () => {
    renderRouted(() => <DownloadsPage />);
    expect(screen.getByText("active.jar")).toBeTruthy();
    expect(screen.getByText("finished.jar")).toBeTruthy();
    expect(screen.getByText("cancelled.jar")).toBeTruthy();
    expect(screen.getByRole("button", { name: "全部" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "已完成" }));
    expect(screen.getByRole("button", { name: "已完成" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("finished.jar")).toBeTruthy();
    expect(screen.queryByText("active.jar")).toBeNull();
    expect(screen.queryByText("cancelled.jar")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "进行中" }));
    expect(screen.getByText("active.jar")).toBeTruthy();
    expect(screen.queryByText("finished.jar")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "已取消" }));
    expect(screen.getByText("cancelled.jar")).toBeTruthy();
    expect(screen.queryByText("active.jar")).toBeNull();
  });

  it("does not present zero statistics while data is unavailable", () => {
    query.available = false;
    renderRouted(() => <DownloadsPage />);
    expect(screen.getAllByText("—")).toHaveLength(4);
  });

  it("virtualizes long task lists instead of mounting every row", () => {
    query.tasks = Array.from({ length: 2000 }, (_, i) => ({
      taskId: `asset-${i}`,
      kind: "asset",
      dest: `/assets/${i}.jar`,
      status: "downloading",
      receivedBytes: 0,
      totalBytes: 100,
      progressPct: 0,
      speedBps: 1024,
      etaSec: 1,
    }));
    renderRouted(() => <DownloadsPage />);

    const rows = screen.getAllByRole("listitem");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(60);
    expect(screen.getByText("0.jar")).toBeTruthy();
    expect(screen.queryByText("1999.jar")).toBeNull();
  });

  it("uses measured row heights for spacers and keeps the scroll anchor stable", () => {
    const observerCallbacks = new Map<Element, (entries: ResizeObserverEntry[]) => void>();
    class FakeResizeObserver {
      constructor(private readonly callback: (entries: ResizeObserverEntry[]) => void) {}
      observe(el: Element): void { observerCallbacks.set(el, this.callback); }
      unobserve(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const rowHeights = new Map<string, number>([
      ["task-0", 96],
      ["task-1", 140],
    ]);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const height = rowHeights.get(this.getAttribute("data-download-task-id") ?? "") ?? 0;
      return {
        x: 0, y: 0, top: 0, left: 0, right: 500, bottom: height, width: 500, height,
        toJSON: () => ({}),
      } as DOMRect;
    });
    query.tasks = Array.from({ length: 50 }, (_, i) => ({
      taskId: `task-${i}`,
      kind: "asset",
      dest: `/assets/${i}.jar`,
      status: "completed",
      receivedBytes: 100,
      totalBytes: 100,
      progressPct: 100,
      speedBps: 0,
      etaSec: null,
    }));
    renderRouted(() => <DownloadsPage />);

    const list = screen.getByRole("list");
    const spacers = Array.from(list.children).filter((el) => el.getAttribute("aria-hidden") !== null);
    expect(spacers).toHaveLength(1);
    // 50 rows: task-0 measured 96px, task-1 measured 140px, the other 48 keep
    // the estimate (total 3308px). The 600px viewport covers 8 rows plus 6 rows
    // of overscan, so 36 rows (2304px) sit in the bottom spacer.
    expect((spacers[0] as HTMLElement).style.height).toBe(`${36 * ESTIMATED_ROW_HEIGHT}px`);
    expect(screen.getByText("0.jar")).toBeTruthy();

    // Grow the already-mounted second row (a wrapped filename or narrow window).
    const rows = screen.getAllByRole("listitem");
    const secondRow = rows[1]!.querySelector("[data-download-task-id=\"task-1\"]")!;
    const observer = observerCallbacks.get(secondRow)!;
    expect(observer).toBeTypeOf("function");
    rowHeights.set("task-1", 200);
    observer([{ target: secondRow, contentRect: { height: 200 }, borderBoxSize: [{ blockSize: 200 }] } as unknown as ResizeObserverEntry]);

    // Total becomes 96 + 200 + 48*64 = 3368px; the 600px viewport now covers 7
    // rows + 6 overscan = 13 mounted rows (96 + 200 + 11*64 = 1000px), leaving
    // 37 rows (2368px) in the bottom spacer.
    const updatedSpacers = Array.from(list.children).filter((el) => el.getAttribute("aria-hidden") !== null);
    expect((updatedSpacers[0] as HTMLElement).style.height).toBe(`${37 * ESTIMATED_ROW_HEIGHT}px`);
    expect(screen.getAllByRole("listitem").length).toBe(13);
  });
});

describe("download list layout", () => {
  it("derives offsets and spacers from measured heights instead of a fixed row height", () => {
    const measured = new Map<string, number>([["a", 80], ["c", 120]]);
    const layout = createRowLayout(["a", "b", "c", "d"], measured, 64);
    expect(layout.heights).toEqual([80, 64, 120, 64]);
    expect(layout.offsets).toEqual([0, 80, 144, 264]);
    expect(layout.totalHeight).toBe(328);

    const range = computeVirtualRange(layout, 0, 100, 0);
    expect(range.startIndex).toBe(0);
    // viewport [0, 100) covers row a (0..80) and row b (80..144).
    expect(range.endIndex).toBe(2);
    expect(range.topSpacerHeight).toBe(0);
    expect(range.bottomSpacerHeight).toBe(120 + 64);

    const scrolled = computeVirtualRange(layout, 120, 100, 0);
    // viewport [120, 220) starts inside b (80..144) and covers c (144..264).
    expect(scrolled.startIndex).toBe(1);
    expect(scrolled.endIndex).toBe(3);
    expect(scrolled.topSpacerHeight).toBe(80);
    expect(scrolled.bottomSpacerHeight).toBe(64);

    const overscanned = computeVirtualRange(layout, 120, 100, 1);
    // One overscan row on each side mounts a as well; bottom is already the last row.
    expect(overscanned.startIndex).toBe(0);
    expect(overscanned.endIndex).toBe(4);
    expect(overscanned.topSpacerHeight).toBe(0);
    expect(overscanned.bottomSpacerHeight).toBe(0);

    expect(computeVirtualRange(layout, 10_000, 100, 0)).toMatchObject({
      startIndex: 2,
      endIndex: 4,
      topSpacerHeight: 144,
      bottomSpacerHeight: 0,
    });
    expect(computeVirtualRange(createRowLayout([], measured), 0, 100, 2)).toEqual({
      startIndex: 0, endIndex: 0, topSpacerHeight: 0, bottomSpacerHeight: 0,
    });
  });

  it("compensates scroll only for measured rows above the viewport", () => {
    const layout = createRowLayout(["a", "b", "c"], new Map([["a", 80], ["b", 64], ["c", 64]]));
    // At the very top the browser already keeps scrollTop at 0, so no correction is needed.
    expect(computeScrollAnchorDelta(layout, [{ taskId: "a", height: 112 }], 0)).toBe(0);
    // Once row a is scrolled fully out of view (scrollTop 80), its growth pushes row b down by 32.
    expect(computeScrollAnchorDelta(layout, [{ taskId: "a", height: 112 }], 80)).toBe(32);
    // Row b is partially visible: growing it must not move the viewport.
    expect(computeScrollAnchorDelta(layout, [{ taskId: "b", height: 140 }], 80)).toBe(0);
    // Once scrolled fully past b, its growth is compensated.
    expect(computeScrollAnchorDelta(layout, [{ taskId: "b", height: 140 }], 200)).toBe(76);
    // Unknown or unchanged rows are ignored.
    expect(computeScrollAnchorDelta(layout, [{ taskId: "missing", height: 200 }, { taskId: "a", height: 80 }], 200)).toBe(0);
  });
});
