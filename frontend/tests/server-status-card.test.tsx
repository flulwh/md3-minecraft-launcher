// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import type { ServerStatus } from "../src/api/types";

const statusMock = vi.fn<(host: string, port?: number) => Promise<ServerStatus>>();
vi.mock("../src/api/launcherApi", () => ({
  serverApi: { status: (host: string, port?: number) => statusMock(host, port) },
}));

import { ServerStatusCard } from "../src/components/ServerStatusCard";

const okStatus: ServerStatus = {
  host: "mc.example.com", port: 25565, online: true, latencyMs: 42, motd: "Hello", favicon: null,
  playersOnline: 7, playersMax: 50, versionName: "1.20.1", protocolVersion: 763,
};

beforeEach(() => {
  statusMock.mockReset();
  localStorage.clear();
});
afterEach(() => cleanup());

describe("ServerStatusCard", () => {
  it("adds a server, pings it, and shows players/latency/version", async () => {
    statusMock.mockResolvedValue(okStatus);
    render(() => <ServerStatusCard />);
    const input = screen.getByLabelText("服务器地址") as HTMLInputElement;
    fireEvent.input(input, { target: { value: "mc.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    await waitFor(() => expect(statusMock).toHaveBeenCalledWith("mc.example.com", 25565));
    await waitFor(() => {
      const state = screen.getByText((_, element) => element?.classList.contains("home-servers__state") === true && (element.textContent ?? "").includes("7/50"));
      expect(state).toBeTruthy();
    });
    expect(screen.getByText(/42ms/)).toBeTruthy();
    expect(screen.getByText(/1\.20\.1/)).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("flu.servers.v1") ?? "[]")).toEqual([{ host: "mc.example.com", port: 25565 }]);
  });

  it("keeps the entry and shows 离线 when the server is unreachable", async () => {
    statusMock.mockResolvedValue({ ...okStatus, online: false, latencyMs: null, playersOnline: null, playersMax: null, versionName: null });
    render(() => <ServerStatusCard />);
    const input = screen.getByLabelText("服务器地址") as HTMLInputElement;
    fireEvent.input(input, { target: { value: "dead.example.com:25566" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    await waitFor(() => expect(statusMock).toHaveBeenCalledWith("dead.example.com", 25566));
    await waitFor(() => expect(screen.getByText("离线")).toBeTruthy());
  });

  it("rejects invalid ports without pinging", () => {
    render(() => <ServerStatusCard />);
    const input = screen.getByLabelText("服务器地址") as HTMLInputElement;
    fireEvent.input(input, { target: { value: "bad.example.com:99999" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(screen.getByText("端口无效")).toBeTruthy();
    expect(statusMock).not.toHaveBeenCalled();
  });
});
