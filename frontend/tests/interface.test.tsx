// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { MemoryRouter, Route, useLocation } from "@solidjs/router";
import { HomePage } from "../src/pages/HomePage";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { activeNav, SideNav } from "../src/layout/SideNav";
import { WindowControls } from "../src/layout/WindowControls";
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
vi.mock("../src/components/LaunchButton", () => ({ LaunchButton: (props: { instanceId: string; extra?: (close: () => void) => any }) => <><button>启动 {props.instanceId}</button>{props.extra?.(() => undefined)}</> }));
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
  const Where = () => { const location = useLocation(); return <output data-testid="where">{location.pathname + location.search}</output>; };

  it("drops the top and bottom bars from the shell", () => {
    const shell = readFileSync(resolve(process.cwd(), "src/layout/AppShell.tsx"), "utf8");
    expect(shell).toContain("<SideNav");
    expect(shell).toContain("<Backdrop />");
    expect(shell).not.toMatch(/LaunchDock|TitleBar|TopNav/);
    expect(readFileSync(resolve(process.cwd(), "src/main.tsx"), "utf8")).toContain("initPersonalize()");
  });

  it("maps the six sidebar entries to real routes", () => {
    uiStore.setState({ currentInstanceId: "second" });
    renderRouted(() => <SideNav />);
    const links = within(screen.getByRole("navigation", { name: "主导航" })).getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["主页", "/"], ["实例", "/instances"], ["模组", "/instances/second?tab=mods"],
      ["市场", "/marketplace"], ["设置", "/settings"], ["关于", "/settings?tab=about"],
    ]);
    expect(activeNav("/instances/second", "?tab=mods")).toBe("mods");
    expect(activeNav("/instances/second", "")).toBe("packs");
    expect(activeNav("/settings", "?tab=about")).toBe("about");
  });

  it("keeps the former entries reachable from the sidebar menu", () => {
    uiStore.setState({ currentInstanceId: "first" });
    renderRouted(() => <SideNav />);
    expect(screen.getByRole("button", { name: "选择账户" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /通知中心/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "更多功能" }));
    const menu = within(screen.getByRole("menu", { name: "更多功能" }));
    expect(menu.getByRole("button", { name: "启动 first" })).toBeTruthy();
    const hrefs = menu.getAllByRole("menuitem").map((item) => item.getAttribute("href"));
    for (const to of ["/versions", "/downloads", "/multiplayer", "/studio", "/studio?tab=tools", "/accounts", "/help", "/marketplace?type=chinese"]) expect(hrefs).toContain(to);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "更多功能" })).toBeNull();
  });

  it("searches the market and servers from the sidebar", async () => {
    renderRouted(() => <><SideNav /><Where /></>);
    const search = async (value: string, to: string) => {
      fireEvent.click(screen.getByRole("button", { name: "搜索" }));
      const input = screen.getByRole("searchbox");
      fireEvent.input(input, { target: { value } });
      fireEvent.keyDown(input, { key: "Enter" });
      await vi.waitFor(() => expect(screen.getByTestId("where").textContent).toContain(to));
    };
    await search("sodium", "/marketplace/search?q=sodium");
    await search("mc.example.com", "/multiplayer?server=mc.example.com");
  });

  it("keeps launch readiness and quick actions in the launch menu", () => {
    renderRouted(() => <HomePage />);
    expect(screen.getByText("检查启动条件")).toBeTruthy();
    for (const name of ["进入世界", "进入服务器", "修复实例", "固定实例", "全部停止", "游戏版本"]) expect(screen.getByRole("menuitem", { name })).toBeTruthy();
  });

  it("shows floating window controls only inside Electron", () => {
    const { container } = render(() => <WindowControls />);
    expect(container.querySelector(".dusk-window")).toBeNull();
    cleanup();
    const minimize = vi.fn();
    (window as any).launcher = { minimize, isMaximized: async () => false, onMaximizedChange: () => () => undefined };
    try {
      const view = render(() => <WindowControls />);
      expect(view.container.querySelector(".dusk-drag")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "最小化" }));
      expect(minimize).toHaveBeenCalled();
    } finally { delete (window as any).launcher; }
  });

  it("shows the home news board and can rotate the tip", () => {
    renderRouted(() => <HomePage />);
    expect(screen.getByRole("heading", { name: "最新资讯" })).toBeTruthy();
    expect(screen.getByText("Minecraft Java 版 26.4.1")).toBeTruthy();
    const tip = screen.getByText("F3 + G 可以显示区块边界。");
    fireEvent.click(screen.getByRole("button", { name: "换一条" }));
    expect(tip.textContent).not.toBe("F3 + G 可以显示区块边界。");
  });

  it("switches the launch target from the home hero", async () => {
    uiStore.setState({ currentInstanceId: "first" });
    renderRouted(() => <HomePage />);
    expect(screen.getByRole("heading", { name: "Minecraft" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "游戏动态" })).toBeTruthy();
    expect(screen.getByText("你创建了「生存世界」")).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: "切换当前实例" }));
    const listbox = await screen.findByRole("listbox", { name: "切换当前实例" });
    fireEvent.click(within(listbox).getByRole("option", { name: /创造世界/ }));
    expect(screen.getByRole("button", { name: "启动 second" })).toBeTruthy();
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
