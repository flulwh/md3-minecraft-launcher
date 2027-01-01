import { describe, expect, it } from "vitest";
import { applyQuickPlayArgs } from "../src/services/launch-service.js";

const exists = (world: string): boolean => world === "my-world";

describe("applyQuickPlayArgs", () => {
  it("injects --quickPlaySingleplayer for a 1.20+ instance with an existing world", () => {
    const args: string[] = [];
    applyQuickPlayArgs(args, "1.20.1", { world: "my-world" }, exists);
    expect(args).toEqual(["--quickPlaySingleplayer", "my-world"]);
  });

  it("injects --quickPlayMultiplayer for host:port", () => {
    const args: string[] = [];
    applyQuickPlayArgs(args, "1.21", { server: "mc.example.com:25565" }, exists);
    expect(args).toEqual(["--quickPlayMultiplayer", "mc.example.com:25565"]);
  });

  it("injects --quickPlayMultiplayer for a bare host", () => {
    const args: string[] = [];
    applyQuickPlayArgs(args, "1.20", { server: "mc.example.com" }, exists);
    expect(args).toEqual(["--quickPlayMultiplayer", "mc.example.com"]);
  });

  it("does nothing without quickPlay", () => {
    const args: string[] = [];
    applyQuickPlayArgs(args, "1.20.1", undefined, exists);
    expect(args).toEqual([]);
  });

  it("rejects targeting both a world and a server", () => {
    const args: string[] = [];
    expect(() => applyQuickPlayArgs(args, "1.20.1", { world: "my-world", server: "mc.example.com" }, exists))
      .toThrow(/只能选择一个目标/);
  });

  it("rejects singleplayer quick play before 1.20", () => {
    expect(() => applyQuickPlayArgs([], "1.18.2", { world: "my-world" }, exists))
      .toThrow(/需要 Minecraft 1\.20\+/);
  });

  it("joins a server with --server on versions before 1.20", () => {
    const args: string[] = [];
    applyQuickPlayArgs(args, "1.18.2", { server: "mc.example.com:25566" }, exists);
    expect(args).toEqual(["--server", "mc.example.com", "--port", "25566"]);
  });

  it("rejects a world that does not exist", () => {
    expect(() => applyQuickPlayArgs([], "1.20.1", { world: "nope" }, exists))
      .toThrow(/不存在/);
  });

  it("rejects invalid world names and server addresses", () => {
    expect(() => applyQuickPlayArgs([], "1.20.1", { world: "../etc" }, exists)).toThrow(/无效/);
    expect(() => applyQuickPlayArgs([], "1.20.1", { server: "bad host" }, exists)).toThrow(/无效/);
  });
});