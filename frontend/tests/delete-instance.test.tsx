// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { MemoryRouter, Route } from "@solidjs/router";
import { ApiError } from "../src/api/http";
import { describeDeleteError } from "../src/lib/deleteErrors";
import { toastStore } from "../src/stores/toastStore";
import type { InstanceDto } from "../src/api/types";

const deleteMutate = vi.fn();
let deletePending = false;
const query = vi.hoisted(() => ({ available: true }));
const instances: InstanceDto[] = [{
  id: "inst-a", name: "生存世界", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: "0.16.0",
  javaPath: null, memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: [], gameArgs: {}, width: null, height: null,
  fullscreen: false, serverIp: null, tags: [], favorite: false, preferredAccountId: null,
  gameDir: "/games/inst-a", status: "READY", installedAt: "2025-01-02", lastError: null, createdAt: "2025-01-02",
}];

vi.mock("../src/hooks/queries", () => ({
  useInstances: () => ({ data: instances, isLoading: false, isError: false }),
  useDeleteInstance: () => ({ mutate: deleteMutate, isPending: deletePending }),
  useDeleteSummary: () => ({ data: { totalSizeBytes: 1024, saves: { count: 1 }, hasBackups: false, backupCount: 0 } }),
  useDuplicateInstance: () => ({ mutate: vi.fn(), isPending: false }),
  useExportInstance: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateInstance: () => ({ mutate: vi.fn(), isPending: false }),
  useJavaRuntimes: () => ({ data: [] }),
  useRepairInstance: () => ({ mutate: vi.fn(), isPending: false }),
  useVersions: () => ({ data: { versions: [], latest: { release: "1.21", snapshot: "1.21" } }, isLoading: false }),
  useLoaders: () => ({ data: [] }),
  useLoaderVersions: () => ({ data: { versions: [] }, isPending: false }),
  useInstall: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../src/components/AccountChip", () => ({ AccountChip: () => <span>账户</span> }));
vi.mock("../src/components/InstallStatusChip", () => ({ InstallStatusChip: () => null }));
vi.mock("../src/lib/actions", () => ({ startLaunch: vi.fn(), previewLaunch: vi.fn(), stopSession: vi.fn() }));

import { InstanceCard } from "../src/components/InstanceCard";

function renderRouted(ui: () => any) {
  return render(() => <MemoryRouter><Route path="*" component={ui} /></MemoryRouter>);
}

beforeEach(() => {
  deleteMutate.mockReset();
  deletePending = false;
  toastStore.setState({ toasts: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("describeDeleteError", () => {
  it("explains install-in-progress and running-game conflicts", () => {
    expect(describeDeleteError(new ApiError("INSTALL_IN_PROGRESS", "Instance is busy with an install.", undefined, 409)))
      .toBe("实例正在安装，请先取消安装或等待安装完成后再删除");
    expect(describeDeleteError(new ApiError("LAUNCH_FAILED", "Instance is currently running.", undefined, 409)))
      .toBe("实例正在运行，请先停止游戏后再删除");
  });
  it("falls back to the error message or a generic message", () => {
    expect(describeDeleteError(new Error("boom"))).toBe("boom");
    expect(describeDeleteError(new ApiError("NOT_FOUND", "Instance 'x' not found", undefined, 404)))
      .toBe("Instance 'x' not found");
    expect(describeDeleteError("weird")).toBe("删除失败，请稍后重试");
    expect(describeDeleteError(new Error(""))).toBe("删除失败，请稍后重试");
  });
});

describe("InstanceCard delete flow", () => {
  it("shows an error toast and keeps the dialog open when deletion is rejected", async () => {
    deleteMutate.mockImplementation((_id: string, opts?: { onError?: (err: unknown) => void }) => {
      opts?.onError?.(new ApiError("LAUNCH_FAILED", "Instance is currently running. Stop the game first.", { instanceId: "inst-a" }, 409));
    });
    renderRouted(() => <InstanceCard instance={instances[0]!} />);
    fireEvent.click(screen.getByRole("button", { name: "实例「生存世界」的更多操作" }));
    const menu = await screen.findByRole("menu", { hidden: true });
    fireEvent.click(within(menu).getByRole("menuitem", { name: /删除实例/, hidden: true }));
    const dialog = await screen.findByRole("dialog", { name: "删除实例「生存世界」？", hidden: true });
    fireEvent.click(within(dialog).getByRole("button", { name: "删除", hidden: true }));
    const toasts = toastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ severity: "error", message: "实例正在运行，请先停止游戏后再删除" });
    expect(screen.getByRole("dialog", { name: "删除实例「生存世界」？", hidden: true })).toBeTruthy();
  });

  it("shows a success toast when deletion succeeds", async () => {
    deleteMutate.mockImplementation((_id: string, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    renderRouted(() => <InstanceCard instance={instances[0]!} />);
    fireEvent.click(screen.getByRole("button", { name: "实例「生存世界」的更多操作" }));
    const menu = await screen.findByRole("menu", { hidden: true });
    fireEvent.click(within(menu).getByRole("menuitem", { name: /删除实例/, hidden: true }));
    const dialog = await screen.findByRole("dialog", { name: "删除实例「生存世界」？", hidden: true });
    fireEvent.click(within(dialog).getByRole("button", { name: "删除", hidden: true }));
    expect(toastStore.getState().toasts[0]).toMatchObject({ severity: "success", message: "已删除实例「生存世界」" });
  });
});
