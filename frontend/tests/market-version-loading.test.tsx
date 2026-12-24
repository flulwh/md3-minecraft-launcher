// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route, createMemoryHistory } from "@solidjs/router";
import { MarketDetailPage } from "../src/pages/MarketDetailPage";
import { marketStore } from "../src/stores/marketStore";

vi.mock("../src/hooks/queries", async () => {
  const { createSignal } = await import("solid-js");
  const [pending, setPending] = createSignal(false);
  const mutate = vi.fn(() => { setPending(true); });
  return {
    useInstances: () => ({ data: [{ id: "inst", name: "生存", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: null, memoryMaxMb: 2048, createdAt: "2025-01-01" }] }),
    useMarketItem: () => ({ data: { id: "proj-1", name: "示例整合包", type: "modpack", provider: "modrinth", slug: "proj-1", description: null, author: "作者", iconUrl: null, downloads: 10, website: null }, isLoading: false, error: null }),
    useMarketVersions: () => ({ data: [{ id: "v1", provider: "modrinth", itemId: "proj-1", versionName: "1.0", minecraftVersions: ["1.20.1"], loader: "fabric", loaders: ["fabric"], fileUrl: "https://example.invalid/v1.mrpack", fileName: "v1.mrpack", fileSize: 10, hash: null, dependencies: [], releaseDate: null }, { id: "v2", provider: "modrinth", itemId: "proj-1", versionName: "2.0", minecraftVersions: ["1.20.1"], loader: "fabric", loaders: ["fabric"], fileUrl: "https://example.invalid/v2.mrpack", fileName: "v2.mrpack", fileSize: 10, hash: null, dependencies: [], releaseDate: null }], isLoading: false, error: null, refetch: vi.fn() }),
    useMarketInstalled: () => ({ data: [] }),
    useMarketUpdates: () => ({ data: [] }),
    useMarketApplyUpdates: () => ({ mutate: vi.fn(), isPending: false }),
    useMarketInstall: () => ({ mutate: vi.fn(), isPending: false }),
    useMarketInstallModpack: () => ({ mutate, get isPending() { return pending(); } }),
    useMarketWorlds: () => ({ data: [], isLoading: false, error: null, refetch: vi.fn() }),
  };
});

function renderAt(path: string, ui: () => any, route = "*") {
  const history = createMemoryHistory();
  history.set({ value: path, replace: true });
  return render(() => (
    <MemoryRouter history={history}>
      <Route path={route} component={ui} />
    </MemoryRouter>
  ));
}

beforeEach(() => {
  marketStore.setState({ instanceId: null, loader: "", version: "", categories: [], sort: "relevance", clearVersion: false, provider: "modrinth", shaderLoader: "" });
});
afterEach(cleanup);

describe("market modpack version loading state", () => {
  it("only spins the clicked modpack version button", async () => {
    renderAt("/marketplace/item/proj-1", () => <MarketDetailPage />, "/marketplace/item/:id");
    const rows = document.querySelectorAll(".version-row");
    expect(rows.length).toBe(2);
    const buttons = screen.getAllByRole("button", { name: /^一键安装$/ });
    expect(buttons.length).toBeGreaterThan(1);
    const rowButtons = Array.from(rows).map((row) => row.querySelector<HTMLButtonElement>(".version-row__side-actions button")!);
    fireEvent.click(buttons[buttons.length - 1]!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.querySelectorAll(".version-row .fk-btn--loading").length).toBe(1);
    expect(rowButtons[0]!.disabled).toBe(true);
    expect(rowButtons[1]!.disabled).toBe(true);
    const loadingRow = document.querySelector(".version-row .fk-btn--loading")?.closest(".version-row");
    expect(loadingRow?.querySelector("strong")?.textContent).toBe("2.0");
  });
});
