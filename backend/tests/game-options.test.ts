import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ContentManager } from "../src/core/content/content-service.js";
import { EventBus } from "../src/websocket/events.js";
import { makeConfig, makeLogger } from "./helpers.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function harness() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "options-test-"));
  roots.push(root);
  const gameDir = path.join(root, ".minecraft");
  fs.mkdirSync(gameDir, { recursive: true });
  let idle = true;
  const instances = {
    require: async () => ({ id: "inst-1" }),
    assertIdle: async () => { if (!idle) throw new Error("instance is running"); },
    gameDirectory: () => gameDir,
  };
  const manager = new ContentManager(makeConfig(), {} as never, instances as never, new EventBus(), makeLogger(), {} as never, {} as never);
  return { manager, gameDir, setRunning: (running: boolean) => { idle = !running; } };
}

describe("game options", () => {
  it("returns missing when options.txt does not exist", async () => {
    const { manager } = harness();
    expect(await manager.readGameOptions("inst-1")).toEqual({ exists: false, entries: [] });
  });
  it("writes and reads key:value entries and keeps values with colons", async () => {
    const { manager, gameDir } = harness();
    await manager.writeGameOptions("inst-1", [
      { key: "renderDistance", value: "12" },
      { key: "lastServer", value: "mc.example:25565" },
    ]);
    expect(fs.readFileSync(path.join(gameDir, "options.txt"), "utf8")).toBe("renderDistance:12\nlastServer:mc.example:25565\n");
    expect((await manager.readGameOptions("inst-1")).entries).toEqual([
      { key: "renderDistance", value: "12" },
      { key: "lastServer", value: "mc.example:25565" },
    ]);
  });
  it("rejects invalid keys, duplicate keys, newline values and running instances", async () => {
    const { manager, setRunning } = harness();
    await expect(manager.writeGameOptions("inst-1", [{ key: "bad key", value: "1" }])).rejects.toThrow("无效的选项名");
    await expect(manager.writeGameOptions("inst-1", [{ key: "a", value: "1" }, { key: "a", value: "2" }])).rejects.toThrow("重复的选项");
    await expect(manager.writeGameOptions("inst-1", [{ key: "a", value: "x\ny" }])).rejects.toThrow("无效的选项值");
    setRunning(true);
    await expect(manager.writeGameOptions("inst-1", [{ key: "a", value: "1" }])).rejects.toThrow("running");
  });
});