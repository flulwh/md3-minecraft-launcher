import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MinecraftProcessManager } from "../src/core/process/process-manager.js";
import { EventBus, Events } from "../src/websocket/events.js";
import { makeLogger } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
describe.skipIf(process.platform === "win32")("supervised process output", () => {
  it("redacts known tokens in broadcast logs and generated crash evidence", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "process-log-")); dirs.push(dir);
    const executable = path.join(dir, "fake-java");
    fs.writeFileSync(executable, '#!/bin/sh\necho "Error accessToken=$2"\nexit 1\n', { mode: 0o755 });
    const bus = new EventBus();
    const messages: string[] = [];
    const crash = new Promise<{ crashReportPath: string }>((resolve) => {
      bus.subscribe((e) => {
        if (e.type === Events.MINECRAFT_LOG) {
          const data = e.data as { message?: string; lines?: Array<{ message: string }> };
          if (Array.isArray(data.lines)) for (const line of data.lines) messages.push(line.message);
          else if (typeof data.message === "string") messages.push(data.message);
        }
        if (e.type === Events.MINECRAFT_CRASH) resolve(e.data as { crashReportPath: string });
      });
    });
    const manager = new MinecraftProcessManager(bus, makeLogger());
    await manager.start({ sessionId: "session-one", instanceId: "instance", command: { javaPath: executable, cwd: dir, args: ["--accessToken", "super-secret-value"], env: {} } });
    const result = await crash;
    expect(messages.join("\n")).toContain("[REDACTED]");
    expect(messages.join("\n")).not.toContain("super-secret-value");
    const report = fs.readFileSync(result.crashReportPath, "utf8");
    expect(report).toContain("[REDACTED]");
    expect(report).not.toContain("super-secret-value");
  });
});
