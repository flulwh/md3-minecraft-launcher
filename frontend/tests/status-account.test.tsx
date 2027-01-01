// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { MemoryRouter, Route } from "@solidjs/router";
import { StatusBar } from "../src/layout/StatusBar";
import { uiStore } from "../src/stores/uiStore";

const accounts = [
  {
    id: "acc-1",
    type: "yggdrasil",
    username: "weakboy",
    authServer: "https://littleskin.cn/api/yggdrasil",
    hasStoredCredentials: true,
    profiles: [
      {
        id: "0123456789abcdef0123456789abcdef",
        name: "weakboy",
        avatarUrl: "https://littleskin.cn/avatar/player/weakboy?png&size=128",
        isActive: true,
      },
    ],
  },
];

vi.mock("../src/hooks/queries", () => ({
  useAccounts: () => ({ data: accounts, isLoading: false, isError: false }),
  useHealth: () => ({ data: { version: "0.1.0" }, isSuccess: true, isError: false }),
}));

function renderStatusBar() {
  return render(() => (
    <MemoryRouter>
      <Route path="*" component={StatusBar} />
    </MemoryRouter>
  ));
}

beforeEach(() => {
  uiStore.setState({ currentAccountId: "acc-1" });
});
afterEach(cleanup);

describe("status bar account", () => {
  it("shows the LittleSkin head and opens a profile panel", async () => {
    renderStatusBar();
    const trigger = await screen.findByRole("button", { name: "当前账户 weakboy" });
    expect(trigger.querySelector("img")?.getAttribute("src")).toContain("littleskin.cn/avatar/player/weakboy");

    fireEvent.click(trigger);
    const panel = await screen.findByRole("dialog", { name: "当前账户资料" });
    expect(panel.textContent).toContain("LittleSkin · 在线");
    expect(panel.textContent).toContain("01234567-89ab-cdef-0123-456789abcdef");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "当前账户资料" })).toBeNull();
  });
});
