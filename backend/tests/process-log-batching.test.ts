import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MinecraftProcessManager } from "../src/core/process/process-manager.js";
import { EventBus, Events } from "../src/websocket/events.js";
import { makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

describe("minecraft log batching", () => {
  it("publishes lines in batches and flushes before the exit event", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "process-batch-")); dirs.push(dir);
    const bus = new EventBus();
    const received: string[] = [];
    let logEvents = 0;
    let linesAtExit = -1;
    const exited = new Promise<void>((resolve) => {
      bus.subscribe((e) => {
        if (e.type === Events.MINECRAFT_LOG) {
          logEvents += 1;
          const data = e.data as { lines?: Array<{ message: string }> };
          expect(Array.isArray(data.lines)).toBe(true);
          for (const line of data.lines ?? []) received.push(line.message);
        }
        if (e.type === Events.MINECRAFT_EXIT) { linesAtExit = received.length; resolve(); }
      });
    });
    const manager = new MinecraftProcessManager(bus, makeLogger());
    // Node itself plays the game: portable across platforms, unlike a shell script.
    const script = "for (let i = 0; i < 500; i++) console.log('line-' + i);";
    await manager.start({
      sessionId: "batch-session",
      instanceId: "instance",
      command: {
        javaPath: process.execPath,
        cwd: dir,
        args: ["-e", script],
        env: Object.fromEntries(
          Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
        ),
      },
    });
    await exited;
    expect(received.length).toBe(500);
    expect(linesAtExit).toBe(500);
    expect(received[0]).toBe("line-0");
    expect(received[499]).toBe("line-499");
    expect(logEvents).toBeLessThan(500);
  }, 20_000);
});