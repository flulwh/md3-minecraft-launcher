// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route } from "@solidjs/router";
import type { InstanceDto } from "../src/api/types";

const instances: InstanceDto[] = [{
  id: "inst-a", name: "生存世界", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: "0.16.0",
  javaPath: null, memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: [], gameArgs: {}, width: null, height: null,
  fullscreen: false, serverIp: null, tags: [], favorite: false, preferredAccountId: null,
  gameDir: "/games/inst-a", status: "READY", installedAt: "2025-01-02", lastError: null, createdAt: "2025-01-02",
}];

vi.mock("../src/hooks/queries", () => ({
  useUpdateInstance: () => ({ mutate: vi.fn(), isPending: false }),
  useJavaRuntimes: () => ({ data: [] }),
  useRepairInstance: () => ({ mutate: vi.fn(), isPending: false }),
  useVersions: () => ({ data: { versions: [], latest: { release: "1.21", snapshot: "1.21" } }, isLoading: false }),
  useLoaders: () => ({ data: [] }),
  useLoaderVersions: () => ({ data: { versions: [] }, isPending: false }),
}));
vi.mock("../src/components/AccountChip", () => ({ AccountChip: () => <button type="button">账户</button> }));
vi.mock("../src/components/InstallStatusChip", () => ({ InstallStatusChip: () => null }));
vi.mock("../src/components/InstanceActions", () => ({ InstanceActions: () => <button type="button">更多</button> }));
vi.mock("../src/lib/actions", () => ({ startLaunch: vi.fn(), previewLaunch: vi.fn(), stopSession: vi.fn() }));

import { InstanceCard } from "../src/components/InstanceCard";

function renderCard() {
  return render(() => (
    <MemoryRouter>
      <Route path="/" component={() => <InstanceCard instance={instances[0]!} />} />
      <Route path="/instances/:id" component={() => <div>实例详情</div>} />
    </MemoryRouter>
  ));
}

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }),
  });
});
afterEach(cleanup);

describe("InstanceCard open", () => {
  it("opens the instance when the title is clicked", async () => {
    renderCard();
    fireEvent.click(screen.getByRole("heading", { name: "生存世界" }));
    expect(await screen.findByText("实例详情")).toBeTruthy();
  });

  it("does not open the instance when the favorite button is clicked", () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "收藏" }));
    expect(screen.queryByText("实例详情")).toBeNull();
    expect(screen.getByRole("heading", { name: "生存世界" })).toBeTruthy();
  });
});
