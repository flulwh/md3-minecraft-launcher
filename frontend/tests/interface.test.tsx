// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { HomePage } from "../src/pages/HomePage";
import { CommandPalette } from "../src/layout/CommandPalette";
import { MarketItemCard } from "../src/components/MarketItemCard";
import { uiStore } from "../src/stores/uiStore";

const instances = [
  { id: "first", name: "生存世界", minecraftVersion: "1.20.1", loader: "fabric", loaderVersion: null, memoryMaxMb: 2048, createdAt: "2025-01-02" },
  { id: "second", name: "创造世界", minecraftVersion: "1.21", loader: "vanilla", loaderVersion: null, memoryMaxMb: 4096, createdAt: "2025-01-01" },
];
vi.mock("../src/hooks/queries", () => ({
  useInstances: () => ({ data: instances, isLoading: false, isError: false }),
  useDownloads: () => ({ data: { tasks: [] }, isError: false }),
  useHistorySessions: () => ({ data: { sessions: [] } }),
}));
vi.mock("../src/components/CreateInstanceDialog", () => ({ CreateInstanceDialog: () => null }));
vi.mock("../src/components/AccountChip", () => ({ AccountChip: () => <span>测试账户</span> }));
vi.mock("../src/components/LaunchButton", () => ({ LaunchButton: ({ instanceId }: { instanceId: string }) => <button>启动 {instanceId}</button> }));
vi.mock("../src/components/magic-ui/animated-list-item", () => ({ AnimatedListItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../src/lib/actions", () => ({ startLaunch: vi.fn() }));

beforeEach(() => {
  uiStore.setState({ paletteOpen: false });
  Object.defineProperty(window, "matchMedia", { writable: true, value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }) });
});
afterEach(cleanup);

describe("launcher interface", () => {
  it("lets the user choose which instance to launch on the home page", async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><HomePage /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "启动 first" })).toBeTruthy();
    await user.click(screen.getByRole("combobox", { name: "选择要启动的实例" }));
    await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: "创造世界" }));
    expect(screen.getByRole("button", { name: "启动 second" })).toBeTruthy();
  });

  it("provides native links for market items", () => {
    render(<MemoryRouter><MarketItemCard item={{ id: "project", name: "示例 Mod", description: null, author: null, iconUrl: null, downloads: 3, type: "mod", provider: "modrinth", slug: null, website: null }} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: /示例 Mod/ }).getAttribute("href")).toBe("/marketplace/item/project");
  });

  it("keeps command search keyboard accessible when there are no results", async () => {
    const user = userEvent.setup();
    uiStore.setState({ paletteOpen: true });
    render(<MemoryRouter><CommandPalette /></MemoryRouter>);
    const search = screen.getByRole("combobox", { name: "命令搜索" });
    await user.type(search, "不存在的命令");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(screen.getByText("没有匹配的结果")).toBeTruthy();
    expect(search.getAttribute("aria-activedescendant")).toBeNull();
    expect(screen.getByRole("dialog", { name: "命令面板" })).toBeTruthy();
  });
});
