// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route } from "@solidjs/router";
import { DownloadsPage } from "../src/pages/DownloadsPage";

const query = vi.hoisted(() => ({
  available: true,
  tasks: [
    { taskId: "one", kind: "asset", dest: "/active.jar", status: "downloading", receivedBytes: 1, totalBytes: 2, progressPct: 50, speedBps: 1024, etaSec: 1 },
    { taskId: "two", kind: "asset", dest: "/finished.jar", status: "completed", receivedBytes: 2, totalBytes: 2, progressPct: 100, speedBps: 0, etaSec: null },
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
afterEach(() => { cleanup(); query.available = true; query.tasks = initialTasks; });

// @solidjs/testing-library's own `location` option hangs in this jsdom/Node environment (lazy import never resolves),
// so wrap in MemoryRouter + a catch-all Route directly.
function renderRouted(ui: () => any) {
  return render(() => <MemoryRouter><Route path="*" component={ui} /></MemoryRouter>);
}

describe("download center", () => {
  it("filters the real task list and exposes selected state", async () => {
    renderRouted(() => <DownloadsPage />);
    expect(screen.getByText("active.jar")).toBeTruthy();
    expect(screen.queryByText("finished.jar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "已完成" }));
    expect(screen.getByRole("button", { name: "已完成" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("finished.jar")).toBeTruthy();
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
});
