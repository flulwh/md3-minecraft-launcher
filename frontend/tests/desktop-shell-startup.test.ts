import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAfterStartup, createStartupLog, debounce } from "../electron/startup";

const host = vi.hoisted(() => ({
  root: "",
  script: "",
  exposed: {} as Record<string, any>,
  invoke: null as any,
  sendSync: null as any,
  ipc: null as any,
  app: null as any,
  win: null as any,
  clearCache: null as any,
}));

vi.mock("electron", async () => {
  const { EventEmitter: Emitter } = await import("node:events");
  host.ipc = new Emitter();
  host.invoke = vi.fn(async (channel: string) => channel);
  host.sendSync = vi.fn(() => "http://127.0.0.1:8788");
  host.clearCache = vi.fn(async () => undefined);
  host.app = Object.assign(new Emitter(), {
    isPackaged: true,
    getPath: () => host.root,
    getVersion: () => "1.0.0",
    getAppMetrics: () => [{ memory: { workingSetSize: 2048, privateBytes: 1024 } }],
  });
  const session = { clearCache: host.clearCache };
  host.win = { focused: true, isDestroyed: () => false, isMinimized: () => false, isFocused: () => host.win.focused, webContents: { session } };
  return {
    app: host.app,
    BrowserWindow: { getAllWindows: () => [host.win] },
    session: { defaultSession: session },
    contextBridge: { exposeInMainWorld: (_k: string, api: object) => { host.exposed = api; } },
    ipcRenderer: Object.assign(host.ipc, { invoke: host.invoke, sendSync: host.sendSync }),
  };
});
vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (cmd: string, args: string[], opts: object) =>
      actual.spawn(cmd, cmd === process.execPath ? ["-e", host.script] : args, opts),
  };
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flu-startup-"));
host.root = tmp;
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe("startup helpers", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("opens the gate after the first frame settles", async () => {
    const win = new EventEmitter();
    const done = vi.fn();
    void createAfterStartup(win, 100, 1000).then(done);
    win.emit("ready-to-show");
    await vi.advanceTimersByTimeAsync(99);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledOnce();
  });

  it("opens the gate without a frame", async () => {
    const done = vi.fn();
    void createAfterStartup(new EventEmitter(), 100, 1000).then(done);
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toHaveBeenCalledOnce();
  });

  it("debounces bursts and flushes on demand", () => {
    const run = vi.fn();
    const d = debounce(run, 100);
    d.call(); d.call();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
    d.call(); d.flush();
    vi.advanceTimersByTime(200);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("trims only after the window stays unfocused", async () => {
    const { startDesktopIdleTrim } = await import("../electron/memory-trim");
    const onTrim = vi.fn();
    const stop = startDesktopIdleTrim(onTrim);
    expect(vi.getTimerCount()).toBe(0);
    host.win.focused = false;
    host.app.emit("browser-window-blur");
    await vi.advanceTimersByTimeAsync(20_000);
    host.win.focused = true;
    host.app.emit("browser-window-focus");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onTrim).not.toHaveBeenCalled();
    host.win.focused = false;
    host.app.emit("browser-window-blur");
    await vi.advanceTimersByTimeAsync(25_000);
    expect(onTrim).toHaveBeenCalledTimes(1);
    expect(host.clearCache).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(onTrim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onTrim).toHaveBeenCalledTimes(2);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("batches startup log lines", async () => {
  const file = path.join(tmp, "startup.log");
  const log = createStartupLog(() => file, 10);
  log("a"); log("b");
  expect(fs.existsSync(file)).toBe(false);
  await vi.waitFor(() => expect(fs.readFileSync(file, "utf8")).toBe("a\nb\n"));
});

describe("preload", () => {
  beforeEach(async () => { await import("../electron/preload"); host.invoke.mockClear(); });

  it("asks for the API base once", () => {
    expect(host.exposed.apiBase()).toBe("http://127.0.0.1:8788");
    expect(host.exposed.apiBase()).toBe("http://127.0.0.1:8788");
    expect(host.sendSync).toHaveBeenCalledOnce();
  });

  it("shares in-flight token requests without caching the token", async () => {
    await Promise.all([host.exposed.getApiToken(), host.exposed.getApiToken()]);
    expect(host.invoke).toHaveBeenCalledTimes(1);
    await host.exposed.getApiToken();
    expect(host.invoke).toHaveBeenCalledTimes(2);
  });

  it("forwards events and unsubscribes", () => {
    const cb = vi.fn();
    const off = host.exposed.onMaximizedChange(cb);
    host.ipc.emit("window:maximized", {}, true);
    off();
    host.ipc.emit("window:maximized", {}, false);
    expect(cb.mock.calls).toEqual([[true]]);
  });
});

describe("backend boot", () => {
  const server = (log: string) => `
    const fs = require('fs'), path = require('path');
    fs.writeFileSync(path.join(process.env.DATA_DIR, '.api-token'), 'tok');
    setTimeout(() => require('http').createServer((_q, r) => r.end('ok')).listen(+process.env.PORT, '127.0.0.1', () => console.log(${JSON.stringify(log)})), 300);
    process.stdin.on('end', () => process.exit(0)); process.stdin.resume();`;

  beforeEach(() => {
    vi.resetModules();
    Object.defineProperty(process, "resourcesPath", { value: tmp, configurable: true });
    fs.mkdirSync(path.join(tmp, "backend", "dist"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "backend", "dist", "server.js"), "");
  });

  it.each(["Launcher API ready", "silent"])("holds token requests until healthy (%s)", async (log) => {
    host.script = server(log);
    const mod = await import("../electron/backend-host");
    const started = mod.startPackagedBackend();
    const boot = mod.waitForBackendBoot();
    expect(boot).not.toBeNull();
    await started;
    await boot;
    expect(mod.waitForBackendBoot()).toBeNull();
    expect((await fetch(`${mod.packagedApiBase()}/api/v1/health`)).status).toBe(200);
    await mod.waitForPackagedBackend();
    await mod.stopPackagedBackend();
  }, 15000);

  it("releases waiters when startup fails", async () => {
    fs.rmSync(path.join(tmp, "backend", "dist", "server.js"));
    const mod = await import("../electron/backend-host");
    const started = mod.startPackagedBackend();
    const boot = mod.waitForBackendBoot();
    await expect(started).rejects.toThrow();
    await boot;
    expect(mod.waitForBackendBoot()).toBeNull();
  });
});
