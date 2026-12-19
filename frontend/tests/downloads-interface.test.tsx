// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { DownloadsPage } from "../src/pages/DownloadsPage";

const query = vi.hoisted(() => ({ available: true }));
vi.mock("../src/hooks/queries", () => ({
  useDownloads: () => ({
    data: query.available ? {
      stats: { active: 1, queued: 0, aggregateSpeedBps: 1024, completedTotal: 1, failedTotal: 0 },
      tasks: [
        { taskId: "one", kind: "asset", dest: "/active.jar", status: "downloading", receivedBytes: 1, totalBytes: 2, progressPct: 50, speedBps: 1024, etaSec: 1 },
        { taskId: "two", kind: "asset", dest: "/finished.jar", status: "completed", receivedBytes: 2, totalBytes: 2, progressPct: 100, speedBps: 0, etaSec: null },
      ],
    } : undefined,
    isLoading: !query.available, error: null, refetch: vi.fn(),
  }),
  useInstances: () => ({ data: [] }),
  useDownloadControl: () => ({ mutate: vi.fn() }),
}));
afterEach(() => { cleanup(); query.available = true; });

describe("download center", () => {
  it("filters the real task list and exposes selected state", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><DownloadsPage /></MemoryRouter>);
    expect(screen.getByText("active.jar")).toBeTruthy();
    expect(screen.queryByText("finished.jar")).toBeNull();
    await user.click(screen.getByRole("button", { name: "已完成" }));
    expect(screen.getByRole("button", { name: "已完成" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("finished.jar")).toBeTruthy();
    expect(screen.queryByText("active.jar")).toBeNull();
  });

  it("does not present zero statistics while data is unavailable", () => {
    query.available = false;
    render(<MemoryRouter><DownloadsPage /></MemoryRouter>);
    expect(screen.getAllByText("—")).toHaveLength(4);
  });
});
