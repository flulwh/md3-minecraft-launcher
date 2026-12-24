// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route, createMemoryHistory } from "@solidjs/router";
import { MarketSearchPage } from "../src/pages/MarketSearchPage";
import { MarketplacePage } from "../src/pages/MarketplacePage";
import { MarketDetailPage } from "../src/pages/MarketDetailPage";
import { MarketItemCard } from "../src/components/MarketItemCard";
import { marketStore } from "../src/stores/marketStore";
import type { MarketContentType, MarketItemSummary, MarketVersion } from "../src/api/types";

const query = vi.hoisted(() => ({
  instances: [{ id: "inst", name: "生存", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: null, memoryMaxMb: 2048, createdAt: "2025-01-01" }],
  item: null as MarketItemSummary | null,
  versions: [] as MarketVersion[],
  searchParams: null as Record<string, unknown> | null,
  installed: [] as { provider: string; projectId: string; fileUrl: string }[],
}));

vi.mock("../src/hooks/queries", () => ({
  useInstances: () => ({ data: query.instances, isLoading: false }),
  useMarketSearch: (params: () => Record<string, unknown>) => {
    query.searchParams = params();
    return { data: [], isLoading: false, error: null, isFetching: false, refetch: vi.fn() };
  },
  useMarketHome: () => ({
    data: { featured: [], popular: [], updated: [] },
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  }),
  useMarketItem: () => ({ data: query.item, isLoading: false, error: null, refetch: vi.fn() }),
  useMarketVersions: () => ({ data: query.versions, isLoading: false, error: null, refetch: vi.fn() }),
  useMarketInstalled: () => ({ data: query.installed }),
  useMarketInstall: () => ({ mutate: vi.fn(), isPending: false }),
}));

function item(type: MarketContentType): MarketItemSummary {
  return { id: "proj-1", name: "示例项目", type, provider: "modrinth", slug: "proj-1", description: null, author: "作者", iconUrl: null, downloads: 10, website: null };
}

function version(id: string): MarketVersion {
  return { id, versionName: id, versionNumber: "1.0", gameVersions: ["1.20.1"], loaders: ["fabric"], loader: "fabric", minecraftVersions: ["1.20.1"], fileUrl: `https://example.invalid/${id}.jar`, fileName: `${id}.jar`, fileSize: 10, releaseDate: null, dependencies: [] } as unknown as MarketVersion;
}

function renderAt(path: string, ui: () => any) {
  const history = createMemoryHistory();
  history.set({ value: path, replace: true });
  render(() => (
    <MemoryRouter history={history}>
      <Route path="*" component={ui} />
    </MemoryRouter>
  ));
  return history;
}

beforeEach(() => {
  query.item = null;
  query.versions = [];
  query.searchParams = null;
  marketStore.setState({ instanceId: null, loader: "", version: "", categories: [], sort: "relevance", clearVersion: false });
});
afterEach(cleanup);

describe("frontend market content types", () => {
  it("offers only the four supported type filters and drops world from the URL", () => {
    renderAt("/marketplace/search?q=sodium&type=world", () => <MarketSearchPage />);
    for (const label of ["Mod", "整合包", "资源包", "光影"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText("存档")).toBeNull();
    // An unknown type (including the removed world type) must not reach the API.
    expect(query.searchParams?.type).toBeUndefined();
  });

  it("maps a supported type from the URL into the search params", () => {
    renderAt("/marketplace/search?q=sodium&type=shader", () => <MarketSearchPage />);
    expect(query.searchParams?.type).toBe("shader");
  });

  it("updates the URL when a type filter chip is clicked", async () => {
    const history = renderAt("/marketplace/search?q=sodium", () => <MarketSearchPage />);
    const chip = screen.getAllByText("光影")[0]!;
    fireEvent.click(chip.parentElement!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(history.get()).toContain("type=shader");
  });

  it("turns modpacks into a real download/import flow instead of dead install buttons", () => {
    query.item = item("modpack");
    query.versions = [version("v1")];
    marketStore.setState({ instanceId: "inst" });
    renderAt("/marketplace/item/proj-1", () => <MarketDetailPage />);
    expect(screen.getByText("整合包作为独立实例导入")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /导入本地整合包/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /获取文件/ }).length).toBeGreaterThan(0);
    // The old dead "暂不支持" install button must not come back.
    expect(screen.queryByText(/暂不支持直接安装/)).toBeNull();
  });

  it("keeps shader detail pages installable regardless of mod loaders and labels cards", () => {
    query.item = item("shader");
    query.versions = [version("v1")];
    marketStore.setState({ instanceId: "inst" });
    renderAt("/marketplace/item/proj-1", () => <MarketDetailPage />);
    expect(screen.queryByText(/暂不支持直接安装/)).toBeNull();
    expect(screen.getAllByText("光影").length).toBeGreaterThan(0);
    const install = screen.getAllByRole("button", { name: /^安装$/ })[0];
    expect(install?.hasAttribute("disabled")).toBe(false);
  });

  it("exposes a PCL-style resource rail and deep-links into a type page", async () => {
    const history = renderAt("/marketplace", () => <MarketplacePage />);
    for (const label of ["全部资源", "Mod", "整合包", "资源包", "光影", "收藏夹"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    fireEvent.click(screen.getByRole("button", { name: /光影/ }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(history.get()).toContain("type=shader");
  });

  it("renders the shader label on market cards and never an empty label", () => {
    renderAt("/marketplace", () => <MarketItemCard item={item("shader")} />);
    expect(screen.getByText("光影")).toBeTruthy();
    expect(screen.queryByText("存档")).toBeNull();
  });
});
