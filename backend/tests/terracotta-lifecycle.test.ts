import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TerracottaService, ownsWorkingDir } from "../src/core/terracotta/terracotta-service.js";
import { watchTerracotta } from "../src/core/terracotta/terracotta-watchdog.js";

const procs: ChildProcess[] = [];
const dirs: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (p: ChildProcess) => p.exitCode === null && p.signalCode === null;

function workDir(root: string, pid: number): string {
  const dir = path.join(root, `2027-01-03-01-02-03-${pid}`);
  fs.mkdirSync(path.join(dir, "embedded-easytier"), { recursive: true });
  dirs.push(dir);
  return dir;
}

function sleeper(): ChildProcess {
  const p = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore", windowsHide: true });
  procs.push(p);
  return p;
}

afterEach(async () => {
  for (const p of procs.splice(0)) p.kill();
  await sleep(200);
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("terracotta lifecycle", () => {
  it("recognizes only its own working directory", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "flu-tc-"));
    dirs.push(root);
    const now = Date.now();
    workDir(root, 1234);
    expect(await ownsWorkingDir(1234, now, root)).toBe(true);
    expect(await ownsWorkingDir(234, now, root)).toBe(false);
    expect(await ownsWorkingDir(1234, now + 60_000, root)).toBe(false);
  });

  it("idles an owned instance and leaves a foreign one alone", async () => {
    const hits: string[] = [];
    const server = http.createServer((req, res) => { hits.push(req.url ?? ""); res.end(); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;

    const foreign = new TerracottaService(os.tmpdir());
    Object.assign(foreign, { port });
    await foreign.stop();
    expect(hits).toEqual([]);

    const child = sleeper();
    const owned = new TerracottaService(os.tmpdir());
    Object.assign(owned, { port, child });
    await Promise.all([owned.stop(), owned.stop()]);
    expect(hits).toEqual(["/state/ide"]);
    expect(alive(child)).toBe(false);
    await expect(owned.prepare()).rejects.toThrow();
    server.closeAllConnections();
    server.close();
  });

  it.runIf(process.platform === "win32")("cleans up only the watched instance's EasyTier", async () => {
    const root = path.join(os.tmpdir(), "terracotta");
    const ping = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE");
    const fakeCore = (dir: string): ChildProcess => {
      const exe = path.join(dir, "embedded-easytier", "easytier-core.exe");
      fs.copyFileSync(ping, exe);
      const p = spawn(exe, ["-n", "60", "127.0.0.1"], { stdio: "ignore", windowsHide: true });
      procs.push(p);
      return p;
    };
    const startedAt = Date.now();
    const target = sleeper();
    const mine = fakeCore(workDir(root, target.pid!));
    const other = fakeCore(workDir(root, target.pid! + 1_000_000));
    watchTerracotta(target.pid!, process.execPath, startedAt);
    await sleep(2500);
    expect(alive(mine)).toBe(true);
    target.kill();
    for (let i = 0; i < 100 && alive(mine); i++) await sleep(100);
    expect(alive(mine)).toBe(false);
    expect(alive(other)).toBe(true);
  });
});
