// @vitest-environment jsdom
import { Suspense, type JSX } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route, createMemoryHistory } from "@solidjs/router";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { MarketplacePage } from "../src/pages/MarketplacePage";
import { MarketSearchPage } from "../src/pages/MarketSearchPage";
import { MarketDetailPage } from "../src/pages/MarketDetailPage";
import { marketStore } from "../src/stores/marketStore";

vi.mock("../src/features/OfficialGroup", () => ({ OfficialMore: () => null }));

let client: QueryClient;
let held: Array<() => void>;
let hold: boolean;

const item = (type: string) => ({ id: `p-${type}`, provider: "modrinth", name: `项目-${type}`, type, slug: type, description: null, author: null, iconUrl: null, website: null, downloads: 5 });

function respond(url: URL): unknown {
  if (url.pathname === "/api/v2/market/providers") return ["modrinth"];
  if (url.pathname === "/api/v2/market/home") return { featured: [item("mod")], popular: [], updated: [] };
  if (url.pathname === "/api/v2/market/search") return { items: [item(url.searchParams.get("type") ?? "mod")], total: 1, offset: 0, limit: 30, hasMore: false };
  return [];
}

function mount(path: string, ui: () => JSX.Element, route = "*") {
  const history = createMemoryHistory();
  history.set({ value: path, replace: true });
  render(() => (
    <QueryClientProvider client={client}>
      <MemoryRouter history={history}>
        <Route path={route} component={() => <Suspense fallback={<p>整页加载</p>}>{ui()}</Suspense>} />
      </MemoryRouter>
    </QueryClientProvider>
  ));
}

const tick = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));
const release = () => { hold = false; held.splice(0).forEach((resolve) => resolve()); };

beforeEach(() => {
  held = [];
  hold = true;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  marketStore.setState({ instanceId: null, loader: "", version: "", categories: [], sort: "relevance", clearVersion: false, provider: "modrinth", shaderLoader: "" });
  Object.defineProperty(window, "matchMedia", { writable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (hold) await new Promise<void>((resolve) => held.push(resolve));
    return new Response(JSON.stringify({ success: true, data: respond(url) }), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

describe("market loading stays local", () => {
  it("keeps the rail and filters usable while a new category loads", async () => {
    hold = false;
    mount("/marketplace", () => <MarketplacePage />);
    await screen.findByText("项目-mod");
    const rail = document.querySelector(".market-rail");

    hold = true;
    fireEvent.click(screen.getByRole("button", { name: /光影/ }));
    await tick();
    expect(held.length).toBeGreaterThan(0);
    expect(screen.queryByText("整页加载")).toBeNull();
    expect(document.querySelector(".market-rail")).toBe(rail);
    expect(screen.getByLabelText("正在载入市场内容")).toBeTruthy();

    const panel = document.querySelector(".market-filter-panel");
    fireEvent.click(screen.getByRole("button", { name: "Iris" }));
    await tick();
    expect(marketStore().shaderLoader).toBe("iris");
    expect(document.querySelector(".market-filter-panel")).toBe(panel);
    expect(screen.queryByText("整页加载")).toBeNull();

    release();
    await screen.findByText("项目-shader");
    expect(screen.queryByLabelText("正在载入市场内容")).toBeNull();
  });

  it("shows search filters during the first load", async () => {
    mount("/marketplace/search?q=sodium", () => <MarketSearchPage />);
    await tick();
    expect(screen.queryByText("整页加载")).toBeNull();
    expect(document.querySelector(".market-filter-panel")).toBeTruthy();
    expect(screen.getByLabelText("正在载入搜索结果")).toBeTruthy();
    release();
    await screen.findByText("项目-mod");
  });

  it("shows the detail skeleton instead of suspending the route", async () => {
    mount("/marketplace/item/abc", () => <MarketDetailPage />, "/marketplace/item/:id");
    await tick();
    expect(screen.queryByText("整页加载")).toBeNull();
    expect(document.querySelector(".market-detail-loading")).toBeTruthy();
  });
});
