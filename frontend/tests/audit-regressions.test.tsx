// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { MemoryRouter, Route, createMemoryHistory } from "@solidjs/router";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import type { JSX } from "solid-js";
import { InstanceDetailPage } from "../src/pages/InstanceDetailPage";
import { InstancesPage } from "../src/pages/InstancesPage";
import { SettingsPage } from "../src/pages/SettingsPage";
import { VersionsPage } from "../src/pages/VersionsPage";
import { MarketplacePage } from "../src/pages/MarketplacePage";
import { KeepAliveOutlet } from "../src/layout/KeepAlivePages";
import { AccountChip } from "../src/components/AccountChip";
import { FEATURES } from "../src/features/catalog";
import { runFeature } from "../src/features/runFeature";
import { SideTools } from "../src/layout/SideTools";
import { bindActions } from "../src/lib/actions";
import { bindQueryCache } from "../src/lib/queryCache";
import { marketStore } from "../src/stores/marketStore";
import { uiStore } from "../src/stores/uiStore";
import { workspaceStore } from "../src/stores/workspaceStore";

const baseInstance = {
  id: "a", name: "生存", minecraftVersion: "1.21", loader: "vanilla", loaderVersion: null, javaPath: null,
  memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: [] as string[], gameArgs: {}, width: 1280, height: 720, fullscreen: false,
  serverIp: "mc.example.com", autoBackup: false, tags: [] as string[], favorite: false, iconPath: null, notes: null,
  customGameDir: null, preferredAccountId: "acc1" as string | null, gameDir: "C:/games/a", status: "READY", installedAt: null,
  lastError: null, createdAt: "2026-01-01T00:00:00.000Z",
};
const account = (id: string, username: string) => ({ id, username, type: "offline", profiles: [], hasStoredCredentials: false });

let instance: typeof baseInstance;
let settings: Record<string, unknown>;
let calls: Array<{ method: string; url: URL; body: any }>;
let client: QueryClient;

function respond(method: string, url: URL, body: any): unknown {
  const path = url.pathname;
  if (path === "/api/v1/instances") return method === "POST" ? { ...instance, ...body } : [instance];
  if (path === "/api/v1/instances/a") {
    if (method === "PATCH") instance = { ...instance, ...body };
    return instance;
  }
  if (path === "/api/v1/accounts") return [account("acc1", "Alice"), account("acc2", "Bob")];
  if (path === "/api/v1/settings") {
    if (method === "PUT") settings = { ...settings, ...body };
    return settings;
  }
  if (path.endsWith("/options")) return { exists: true, entries: [{ key: "renderDistance", value: "12" }] };
  if (path.endsWith("/backups")) return [{ id: "b1", fileName: "b1.zip", label: null }];
  if (path.includes("/launch/sessions")) return { sessions: [] };
  if (path.includes("/launch/playtime")) return { totalSeconds: 0, instances: [] };
  if (path.includes("/system/memory")) return { totalMemMb: 16384, freeMemMb: 8192, usedMemMb: 8192, heapCapMb: 12288, sliderMaxMb: 12288, recommendedMb: 2048, reason: "" };
  if (path.includes("/memory-recommendation")) return { recommendedMb: 2048, minMb: 1024, maxMb: 8192, totalMemMb: 16384, reason: "" };
  if (path === "/api/v1/toolkit/run") return { action: body.action, ok: true, message: "done", data: { instancesDir: "C:/games" } };
  if (path === "/api/v1/versions") return { versions: [{ id: "1.21", type: "release" }, { id: "1.20", type: "release" }] };
  if (/\/loaders\/[^/]+\/versions$/.test(path)) return { versions: [{ id: "3.0-beta", stable: false }, { id: "2.0", stable: true }, { id: "1.0", stable: true }] };
  if (path === "/api/v2/market/providers") return ["modrinth"];
  if (path === "/api/v2/market/home") return { featured: [], popular: [], updated: [] };
  if (path === "/api/v2/market/search") {
    const type = url.searchParams.get("type") ?? "mod";
    const items = type === "modpack" ? [] : [{ id: type, provider: "modrinth", name: `汉化-${type}`, type, slug: type, description: null, author: null, iconUrl: null, website: null, downloads: 5 }];
    return { items, total: items.length, offset: 0, limit: 30, hasMore: false };
  }
  return [];
}

function mount(path: string, ui: () => JSX.Element, route = "*") {
  const history = createMemoryHistory();
  history.set({ value: path, replace: true });
  render(() => (
    <QueryClientProvider client={client}>
      <MemoryRouter history={history}>
        <Route path={route} component={ui} />
      </MemoryRouter>
    </QueryClientProvider>
  ));
  return history;
}

const feature = (action: string) => FEATURES.find((item) => "action" in item.run && item.run.action === action)!;
const toolkitCalls = (action: string) => calls.filter((call) => call.body?.action === action);
const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

async function answer(label: string) {
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: label }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

beforeEach(() => {
  instance = { ...baseInstance };
  settings = { memoryAuto: false, mirrorMode: "auto", downloadConcurrency: 8 };
  calls = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  bindActions({ qc: client, navigate: () => undefined });
  uiStore.setState({ currentInstanceId: "a", currentAccountId: "acc1" });
  workspaceStore.setState({ collections: [] });
  marketStore.setState({ instanceId: null, loader: "", version: "", categories: [], sort: "relevance", clearVersion: false, provider: "modrinth", shaderLoader: "" });
  Object.defineProperty(window, "matchMedia", { writable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    return new Response(JSON.stringify({ success: true, data: respond(method, url, body) }), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  client.clear();
  bindQueryCache(null);
  delete (window as any).launcher;
  vi.unstubAllGlobals();
});

describe("one-click tools", () => {
  it("restores the latest backup only after confirmation", async () => {
    const restores = () => calls.filter((call) => call.url.pathname.endsWith("/restore"));
    let pending = runFeature(feature("restoreLatest"), () => undefined);
    await answer("取消");
    expect((await pending).cancelled).toBe(true);
    expect(restores()).toHaveLength(0);
    pending = runFeature(feature("restoreLatest"), () => undefined);
    await answer("还原");
    await pending;
    expect(restores()).toHaveLength(1);
  });

  it.each([["pruneBackups", "backup.prune", "删除"], ["cache.cleanLibraries", "cache.cleanLibraries", "清空"]])(
    "confirms %s before running it", async (action, toolkit, label) => {
      let pending = runFeature(feature(action), () => undefined);
      await answer("取消");
      expect((await pending).cancelled).toBe(true);
      expect(toolkitCalls(toolkit)).toHaveLength(0);
      pending = runFeature(feature(action), () => undefined);
      await answer(label);
      await pending;
      expect(toolkitCalls(toolkit)).toHaveLength(1);
    });

  it("opens the selected game directory and falls back to the instances directory", async () => {
    const openPath = vi.fn(async () => "");
    (window as any).launcher = { openPath };
    mount("/", () => <SideTools />);
    const openDir = async () => {
      fireEvent.click(screen.getByRole("button", { name: "更多功能" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "打开目录" }));
    };
    await openDir();
    await vi.waitFor(() => expect(openPath).toHaveBeenCalledWith("C:/games/a"));
    uiStore.setState({ currentInstanceId: null });
    await openDir();
    await vi.waitFor(() => expect(openPath).toHaveBeenCalledWith("C:/games"));
  });
});

describe("settings sync", () => {
  it("keeps a tool-applied mirror when other settings are saved", async () => {
    mount("/settings?tab=downloads", () => <SettingsPage />);
    await vi.waitFor(() => expect(client.getQueryData(["settings"])).toBeTruthy());
    await tick();
    fireEvent.input(screen.getByLabelText("HTTP 代理"), { target: { value: "http://127.0.0.1:7890" } });
    await runFeature(feature("mirrorBmcl"), () => undefined);
    await tick();
    fireEvent.click(screen.getByRole("button", { name: "保存设置" }));
    await vi.waitFor(() => expect(settings.httpProxy).toBe("http://127.0.0.1:7890"));
    expect(settings.mirrorMode).toBe("bmclapi");
  });

  it("adopts outside instance changes and preserves local edits", async () => {
    mount("/instances/a?tab=settings", () => <InstanceDetailPage />, "/instances/:id");
    const ip = await screen.findByLabelText("自动连接服务器");
    client.setQueryData(["instances", "a"], (instance = { ...instance, memoryMaxMb: 4096 }));
    await tick();
    expect(screen.queryByRole("button", { name: "保存更改" })).toBeNull();
    fireEvent.input(ip, { target: { value: "play.example.com" } });
    client.setQueryData(["instances", "a"], (instance = { ...instance, tags: ["常用"] }));
    await tick();
    fireEvent.click(await screen.findByRole("button", { name: "保存更改" }));
    await vi.waitFor(() => expect(instance.serverIp).toBe("play.example.com"));
    expect(instance).toMatchObject({ memoryMaxMb: 4096, tags: ["常用"] });
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "保存更改" })).toBeNull());
  });

  it("keeps the same game option input while typing", async () => {
    mount("/instances/a?tab=settings", () => <InstanceDetailPage />, "/instances/:id");
    const input = await screen.findByLabelText("renderDistance") as HTMLInputElement;
    input.focus();
    fireEvent.input(input, { target: { value: "1" } });
    fireEvent.input(input, { target: { value: "16" } });
    expect(screen.getByLabelText("renderDistance")).toBe(input);
    expect(document.activeElement).toBe(input);
    fireEvent.click(screen.getByRole("button", { name: "保存游戏选项" }));
    await vi.waitFor(() => expect(calls.find((call) => call.method === "PUT")?.body).toEqual({ entries: [{ key: "renderDistance", value: "16" }] }));
  });
});

describe("instance controls", () => {
  it("shows the newly pinned account", async () => {
    mount("/", () => <AccountChip instanceId="a" />);
    fireEvent.click(await screen.findByText("Alice"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Bob" }));
    await vi.waitFor(() => expect(document.querySelector(".fk-account-chip__name")?.textContent).toBe("Bob"));
  });

  it("clears the collection filter", async () => {
    const id = workspaceStore.getState().addCollection({ name: "空集合" });
    const history = mount(`/instances?collection=${id}`, () => <InstancesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "清除筛选" }));
    await vi.waitFor(() => expect(history.get()).not.toContain("collection"));
    history.set({ value: `/instances?collection=${id}` });
    await screen.findByRole("button", { name: "清除筛选" });
    fireEvent.click(within(screen.getByRole("group", { name: "按集合筛选" })).getByRole("button", { name: "全部" }));
    await vi.waitFor(() => expect(history.get()).not.toContain("collection"));
  });

  it("defaults to the newest stable loader and installs the picked one", async () => {
    mount("/versions", () => <VersionsPage />);
    fireEvent.click((await screen.findAllByText("1.21"))[0]!);
    fireEvent.click(within(screen.getByRole("group", { name: "加载器" })).getByRole("button", { name: /fabric/i }));
    const picker = await screen.findByRole("combobox", { name: "加载器版本" });
    expect(picker.textContent).toContain("2.0");
    fireEvent.click(picker);
    fireEvent.click(await screen.findByRole("option", { name: "1.0" }));
    fireEvent.click(screen.getByRole("button", { name: "安装" }));
    await vi.waitFor(() => expect(calls.find((call) => call.method === "POST")?.body.loaderVersion).toBe("1.0"));
  });
});

describe("marketplace", () => {
  const searches = () => calls.filter((call) => call.url.pathname === "/api/v2/market/search").map((call) => call.url.searchParams);

  it("applies loader and shader filters after switching from the overview", async () => {
    const history = mount("/marketplace", () => <MarketplacePage />);
    history.set({ value: "/marketplace?type=mod" });
    fireEvent.click(await screen.findByRole("button", { name: "Forge" }));
    await vi.waitFor(() => expect(searches().some((q) => q.get("loader") === "forge")).toBe(true));
    history.set({ value: "/marketplace?type=shader" });
    fireEvent.click(await screen.findByRole("button", { name: "Iris" }));
    await vi.waitFor(() => expect(searches().some((q) => q.get("shaderLoader") === "iris")).toBe(true));
  });

  it("keeps filters chosen after leaving a cached search page", async () => {
    const history = mount("/marketplace/search?q=sodium", () => <KeepAliveOutlet />);
    await screen.findByRole("heading", { name: /sodium/ }, { timeout: 4000 });
    history.set({ value: "/marketplace?type=mod" });
    await screen.findByRole("group", { name: "加载器筛选" }, { timeout: 4000 });
    marketStore.getState().setLoader("forge");
    marketStore.getState().toggleCategory("library");
    await tick(50);
    expect(marketStore().loader).toBe("forge");
    expect([...marketStore().categories]).toEqual(["library"]);
  });

  it("lists Chinese translations across content types", async () => {
    mount("/marketplace?type=chinese", () => <MarketplacePage />);
    expect(await screen.findByText("汉化-mod")).toBeTruthy();
    expect(screen.getByText("汉化-resourcepack")).toBeTruthy();
  });
});
