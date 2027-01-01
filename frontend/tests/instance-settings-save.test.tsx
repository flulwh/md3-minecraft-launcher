// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route, createMemoryHistory } from "@solidjs/router";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { InstanceDetailPage } from "../src/pages/InstanceDetailPage";
import { wsClient } from "../src/ws/wsClient";

const instance = {
  id: "a", name: "生存", minecraftVersion: "1.21", loader: "vanilla", loaderVersion: null, javaPath: null,
  memoryMinMb: null, memoryMaxMb: 2048, jvmArgs: [], gameArgs: {}, width: 1280, height: 720, fullscreen: false,
  serverIp: "mc.example.com", autoBackup: false, tags: [], favorite: false, iconPath: null, notes: null,
  customGameDir: null, preferredAccountId: null, gameDir: "C:/a", status: "READY", installedAt: null,
  lastError: null, createdAt: "2026-01-01T00:00:00.000Z",
};

const patches: unknown[] = [];

function respond(url: string): unknown {
  if (/\/instances\/a$/.test(url)) return instance;
  if (/\/instances$/.test(url)) return [instance];
  if (url.includes("/launch/sessions")) return { sessions: [] };
  if (url.includes("/launch/playtime")) return { totalSeconds: 0, instances: [] };
  if (url.includes("/settings")) return { memoryAuto: false };
  if (url.includes("/system/memory")) return { totalMemMb: 16384, freeMemMb: 8192, usedMemMb: 8192, heapCapMb: 12288, sliderMaxMb: 12288, recommendedMb: 2048, reason: "" };
  if (url.includes("/memory-recommendation")) return { recommendedMb: 2048, minMb: 1024, maxMb: 8192, totalMemMb: 16384, reason: "" };
  return [];
}

beforeEach(() => {
  patches.length = 0;
  Object.defineProperty(window, "matchMedia", { writable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH") patches.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ success: true, data: respond(String(input)) }), { status: 200 });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("instance settings form", () => {
  it("sends null for cleared fields and keeps receiving events for every instance", async () => {
    const subscribe = vi.spyOn(wsClient, "subscribe");
    const history = createMemoryHistory();
    history.set({ value: "/instances/a?tab=settings" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(() => (
      <QueryClientProvider client={client}>
        <MemoryRouter history={history}>
          <Route path="/instances/:id" component={InstanceDetailPage} />
        </MemoryRouter>
      </QueryClientProvider>
    ));
    fireEvent.input(await screen.findByLabelText("自动连接服务器"), { target: { value: "" } });
    fireEvent.input(screen.getByLabelText("窗口宽度"), { target: { value: "" } });
    fireEvent.input(screen.getByLabelText("窗口高度"), { target: { value: "" } });
    fireEvent.click(await screen.findByRole("button", { name: "保存更改" }));
    await vi.waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ serverIp: null, width: null, height: null, javaPath: null, autoBackup: false });
    expect(subscribe).not.toHaveBeenCalled();
  });
});
