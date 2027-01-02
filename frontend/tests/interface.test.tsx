// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { MemoryRouter, Route } from "@solidjs/router";
import { HomePage } from "../src/pages/HomePage";
import { LaunchDock } from "../src/layout/LaunchDock";
import { CommandPalette } from "../src/layout/CommandPalette";
import { MarketItemCard } from "../src/components/MarketItemCard";
import { uiStore } from "../src/stores/uiStore";

const instances = [
  { id: "first", name: "生存世界", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: null, memoryMaxMb: 2048, createdAt: "2025-01-02" },
  { id: "second", name: "创造世界", minecraftVersion: "1.21", loader: "vanilla", loaderVersion: null, memoryMaxMb: 4096, createdAt: "2025-01-01" },
];
vi.mock("../src/hooks/queries", () => ({
  useInstances: () => ({ data: instances, isLoading: false, isError: false }),
  useAccounts: () => ({ data: [], isLoading: false, isError: false }),
  useDownloads: () => ({ data: { tasks: [] }, isError: false }),
  useHistorySessions: () => ({ data: { sessions: [] } }),
  useJavaEnsure: () => ({ mutate: () => undefined, isPending: false }),
  useInstanceReadiness: () => ({ data: undefined, refetch: () => undefined }),
  useMarketUpdates: () => ({ data: [], isFetching: false, isPending: false, error: null, refetch: () => undefined }),
  useNews: () => ({ data: { source: "mojang", featured: { id: "26-4-1", version: "26.4.1", title: "Minecraft Java 版 26.4.1", kind: "release", kindLabel: "正式版", date: "2026-12-17T14:36:40.000Z", excerpt: "修复崩溃。", highlights: [], imageUrl: null, articleUrl: "https://www.minecraft.net" }, entries: [] }, isLoading: false, isError: false, refetch: () => undefined }),
  useMarketHome: () => ({ data: { featured: [], popular: [], updated: [] }, isLoading: false, isError: false }),
}));
vi.mock("../src/components/CreateInstanceDialog", () => ({ CreateInstanceDialog: () => null }));
vi.mock("../src/components/AccountChip", () => ({ AccountChip: () => <span>测试账户</span> }));
vi.mock("../src/components/LaunchButton", () => ({ LaunchButton: (props: { instanceId: string }) => <button>启动 {props.instanceId}</button> }));
vi.mock("../src/components/magic-ui/animated-list-item", () => ({ AnimatedListItem: (props: { children?: any }) => <div>{props.children}</div> }));
vi.mock("../src/lib/actions", () => ({ startLaunch: vi.fn() }));

// @solidjs/testing-library's own `location` option hangs in this jsdom/Node environment (lazy import never resolves),
// so wrap in MemoryRouter + a catch-all Route directly.
function renderRouted(ui: () => any) {
  return render(() => <MemoryRouter><Route path="*" component={ui} /></MemoryRouter>);
}

beforeEach(() => {
  uiStore.setState({ paletteOpen: false });
  Object.defineProperty(window, "matchMedia", { writable: true, value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }) });
});
afterEach(cleanup);

describe("launcher interface", () => {
  it("lets the user choose which instance to launch from the bottom bar", async () => {
    renderRouted(() => <LaunchDock />);
    expect(screen.getByRole("button", { name: "启动 first" })).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: "选择要启动的实例" }));
    // Fabric Kit renders the listbox through a portal; options carry the instance name plus metadata.
    const listbox = await screen.findByRole("listbox", { name: "选择要启动的实例" });
    fireEvent.click(within(listbox).getByRole("option", { name: /创造世界/ }));
    expect(screen.getByRole("button", { name: "启动 second" })).toBeTruthy();
  });

  it("shows the home news board and can rotate the tip", () => {
    renderRouted(() => <HomePage />);
    expect(screen.getByRole("heading", { name: "Minecraft 动态" })).toBeTruthy();
    expect(screen.getByText("Minecraft Java 版 26.4.1")).toBeTruthy();
    const tip = screen.getByText("F3 + G 可以显示区块边界。");
    fireEvent.click(screen.getByRole("button", { name: "换一条" }));
    expect(tip.textContent).not.toBe("F3 + G 可以显示区块边界。");
  });

  it("provides native links for market items", () => {
    renderRouted(() => <MarketItemCard item={{ id: "project", name: "示例 Mod", description: null, author: null, iconUrl: null, downloads: 3, type: "mod", provider: "modrinth", slug: null, website: null }} />);
    expect(screen.getByRole("link", { name: /示例 Mod/ }).getAttribute("href")).toBe("/marketplace/item/project?from=mod");
  });

  it("keeps command search keyboard accessible when there are no results", async () => {
    uiStore.setState({ paletteOpen: true });
    renderRouted(() => <CommandPalette />);
    // SUID Dialog portals its content and marks surrounding nodes aria-hidden.
    const dialog = screen.getByRole("dialog", { name: "命令面板", hidden: true });
    const search = screen.getByRole("combobox", { name: "命令搜索", hidden: true });
    fireEvent.input(search, { target: { value: "不存在的命令" } });
    fireEvent.keyDown(dialog, { key: "ArrowDown" });
    fireEvent.keyDown(dialog, { key: "Enter" });
    expect(screen.getByText("没有匹配的结果")).toBeTruthy();
    expect(search.getAttribute("aria-activedescendant")).toBeNull();
    expect(screen.getByRole("dialog", { name: "命令面板", hidden: true })).toBeTruthy();
  });
});
