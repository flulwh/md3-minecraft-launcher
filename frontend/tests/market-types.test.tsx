// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route, createMemoryHistory } from "@solidjs/router";
import { MarketSearchPage } from "../src/pages/MarketSearchPage";
import { MarketplacePage } from "../src/pages/MarketplacePage";
import { MarketDetailPage } from "../src/pages/MarketDetailPage";
import { MarketItemCard } from "../src/components/MarketItemCard";
import { WorldsPanel } from "../src/components/ContentListPanel";
import { marketStore } from "../src/stores/marketStore";
import type { MarketContentType, MarketItemSummary, MarketVersion } from "../src/api/types";

const query = vi.hoisted(() => ({
  instances: [{ id: "inst", name: "生存", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: null, memoryMaxMb: 2048, createdAt: "2025-01-01" }],
  item: null as MarketItemSummary | null,
  versions: [] as MarketVersion[],
  searchParams: null as Record<string, unknown> | null,
  total: 0,
  worlds: [] as { name: string; sizeBytes: number; lastModified: string; datapackCount: number }[],
  providers: ["modrinth"] as string[],
  installed: [] as { provider: string; projectId: string; fileUrl: string }[],
}));

vi.mock("../src/hooks/queries", () => ({
  useInstances: () => ({ data: query.instances, isLoading: false }),
  useMarketSearch: (params: () => Record<string, unknown>) => {
    query.searchParams = params();
    return { data: { items: [], total: query.total, offset: 0, limit: 30, hasMore: false }, isLoading: false, error: null, isFetching: false, refetch: vi.fn() };
  },
  useChineseMarket: () => ({ data: undefined, error: null, isFetching: false, refetch: vi.fn() }),
  useMarketProviders: () => ({ data: query.providers }),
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
  useMarketUpdates: () => ({ data: [] }),
  useMarketApplyUpdates: () => ({ mutate: vi.fn(), isPending: false }),
  useMarketInstall: () => ({ mutate: vi.fn(), isPending: false }),
  useMarketInstallModpack: () => ({ mutate: vi.fn(), isPending: false }),
  useMarketWorlds: () => ({ data: query.worlds, isLoading: false, error: null, refetch: vi.fn() }),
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
  query.total = 0;
  query.worlds = [];
  query.providers = ["modrinth"];
  marketStore.setState({ instanceId: null, loader: "", version: "", categories: [], sort: "relevance", clearVersion: false, provider: "modrinth", shaderLoader: "" });
});
afterEach(cleanup);

describe("frontend market content types", () => {
  it("offers all six resource types and forwards world/deep links to the API", () => {
    renderAt("/marketplace/search?q=sodium&type=world", () => <MarketSearchPage />);
    for (const label of ["Mod", "整合包", "资源包", "光影", "数据包", "存档"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(query.searchParams?.type).toBe("world");
    expect(query.searchParams?.offset).toBe(0);
  });

  it("does not fake a Modrinth world listing when CurseForge is unavailable", () => {
    renderAt("/marketplace/search?q=&type=world", () => <MarketSearchPage />);
    expect(screen.getByText("世界存档需要 CurseForge")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Modrinth" })).toBeNull();
  });

  it("switches world browsing to CurseForge when that source is configured", async () => {
    query.providers = ["modrinth", "curseforge"];
    renderAt("/marketplace?type=world", () => <MarketplacePage />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(marketStore().provider).toBe("curseforge");
    expect(screen.getByRole("button", { name: "CurseForge" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "Modrinth" })).toBeNull();
  });

  it("maps a supported type from the URL into the search params", () => {
    renderAt("/marketplace/search?q=sodium&type=shader", () => <MarketSearchPage />);
    expect(query.searchParams?.type).toBe("shader");
  });

  it("exposes Iris/OptiFine as a shader-only search dimension", async () => {
    renderAt("/marketplace/search?q=sodium&type=shader", () => <MarketSearchPage />);
    fireEvent.click(screen.getByRole("button", { name: "OptiFine" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(marketStore().shaderLoader).toBe("optifine");
  });

  it("pages through a result set with the real total count", async () => {
    query.total = 90;
    renderAt("/marketplace/search?q=sodium", () => <MarketSearchPage />);
    expect(screen.getByText(/1–24 \/ 共 90 项/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText(/第 2 \/ 4 页/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "上一页" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText(/第 1 \/ 4 页/)).toBeTruthy();
  });

  it("updates the URL when a type filter chip is clicked", async () => {
    const history = renderAt("/marketplace/search?q=sodium", () => <MarketSearchPage />);
    const chip = screen.getAllByText("光影")[0]!;
    fireEvent.click(chip.parentElement!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(history.get()).toContain("type=shader");
  });

  it("makes modpacks a one-click install and keeps a manual local-import fallback", () => {
    query.item = item("modpack");
    query.versions = [{ ...version("v1"), fileName: "v1.mrpack" }];
    marketStore.setState({ instanceId: "inst" });
    renderAt("/marketplace/item/proj-1", () => <MarketDetailPage />);
    expect(screen.getByText("整合包会创建独立实例并自动安装")).toBeTruthy();
    const oneClick = screen.getAllByRole("button", { name: /一键安装/ });
    expect(oneClick.length).toBeGreaterThan(0);
    expect(oneClick.every((button) => !button.hasAttribute("disabled"))).toBe(true);
    expect(screen.getAllByRole("button", { name: /导入本地包/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/暂不支持直接安装/)).toBeNull();
  });

  it("offers one-click install for CurseForge zip modpack files", () => {
    query.item = item("modpack");
    query.versions = [{ ...version("v1"), fileName: "curseforge-pack.zip" }];
    renderAt("/marketplace/item/proj-1", () => <MarketDetailPage />);
    const oneClick = screen.getAllByRole("button", { name: /一键安装/ });
    expect(oneClick.every((button) => !button.hasAttribute("disabled"))).toBe(true);
  });

  it("does not offer a failing one-click install for a non-archive modpack file", () => {
    query.item = item("modpack");
    query.versions = [{ ...version("v1"), fileName: "readme.txt" }];
    renderAt("/marketplace/item/proj-1", () => <MarketDetailPage />);
    const oneClick = screen.getAllByRole("button", { name: /一键安装/ });
    expect(oneClick.every((button) => button.hasAttribute("disabled"))).toBe(true);
    expect(screen.getByText(/没有可导入的整合包文件/)).toBeTruthy();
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
    for (const label of ["全部资源", "Mod", "整合包", "资源包", "光影", "数据包", "存档", "收藏夹"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    fireEvent.click(screen.getByRole("button", { name: /光影/ }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("heading", { name: "光影" })).toBeTruthy();
    expect(history.get()).toContain("type=shader");
    expect(screen.getByLabelText("正在载入市场内容")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByText(/光影 · 全部项目|这个筛选下没有内容/)).toBeTruthy();
  });

  it("shows world saves and their data-pack count in an instance", () => {
    query.worlds = [{ name: "生存世界", sizeBytes: 2048, lastModified: "2025-01-02T03:04:05.000Z", datapackCount: 3 }];
    renderAt("/marketplace", () => <WorldsPanel instanceId="inst" gameDir="/tmp/inst" />);
    expect(screen.getByText("世界与数据包")).toBeTruthy();
    expect(screen.getByText("生存世界")).toBeTruthy();
    expect(screen.getByText(/3 个数据包/)).toBeTruthy();
  });

  it("renders the shader label on market cards and never an empty label", () => {
    renderAt("/marketplace", () => <MarketItemCard item={item("shader")} />);
    expect(screen.getByText("光影")).toBeTruthy();
    cleanup();
    for (const [type, label] of [["datapack", "数据包"], ["world", "存档"]] as const) {
      renderAt("/marketplace", () => <MarketItemCard item={item(type)} />);
      expect(screen.getByText(label)).toBeTruthy();
      cleanup();
    }
  });
});
