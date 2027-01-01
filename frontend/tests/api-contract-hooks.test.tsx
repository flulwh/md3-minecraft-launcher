// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen } from "@solidjs/testing-library";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import type { JSX } from "solid-js";
import { instancesApi } from "../src/api/instancesApi";
import { marketApi } from "../src/api/marketApi";
import type { PublicAccount } from "../src/api/types";
import { AccountProfilePanel } from "../src/components/AccountProfilePanel";
import { qk, useMarketApplyUpdates, useRepairInstance } from "../src/hooks/queries";
import { repairStore } from "../src/stores/repairStore";

afterEach(() => {
  cleanup();
  repairStore.setState({ active: {} });
  vi.restoreAllMocks();
});

function setup<T>(hook: () => T) {
  const client = new QueryClient();
  const wrapper = (props: { children: JSX.Element }) => (
    <QueryClientProvider client={client}>{props.children}</QueryClientProvider>
  );
  return { client, result: renderHook(hook, { wrapper }).result };
}

describe("mutation side effects", () => {
  it("clears the previous repair's progress before starting a new one", async () => {
    let activeAtRequest: unknown = "not called";
    vi.spyOn(instancesApi, "repair").mockImplementation((async () => {
      activeAtRequest = repairStore.getState().active["a"];
      return {};
    }) as never);
    repairStore.setState({ active: { a: {} as never } });
    const { result } = setup(() => useRepairInstance("a"));
    await result.mutateAsync();
    expect(activeAtRequest).toBeUndefined();
  });

  it("refreshes the instance content list after applying all updates", async () => {
    vi.spyOn(marketApi, "applyUpdates").mockResolvedValue({} as never);
    const { client, result } = setup(() => useMarketApplyUpdates());
    client.setQueryData(qk.content("a", "mod"), []);
    client.setQueryData(qk.content("b", "mod"), []);
    await result.mutateAsync("a");
    expect(client.getQueryState(qk.content("a", "mod"))?.isInvalidated).toBe(true);
    expect(client.getQueryState(qk.content("b", "mod"))?.isInvalidated).toBe(false);
  });
});

describe("account labels", () => {
  it("does not label a Microsoft account as LittleSkin", async () => {
    const account = { id: "m", type: "microsoft", username: "Alex", profiles: [] } as unknown as PublicAccount;
    const anchor = document.createElement("button");
    render(() => (
      <AccountProfilePanel open anchor={anchor} account={account} accounts={[account]}
        onClose={() => {}} onSelect={() => {}} onManage={() => {}} />
    ));
    const panel = await screen.findByRole("dialog", { name: "当前账户资料" });
    expect(panel.textContent).toContain("微软正版 · 在线");
    expect(panel.textContent).not.toContain("LittleSkin");
    expect(panel.textContent).not.toContain("Yggdrasil");
  });
});
