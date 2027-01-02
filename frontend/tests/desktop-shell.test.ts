import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { instanceArg, instanceFromArgv, instanceHash, isAllowedExternalUrl, shortcutFileName } from "../electron/shell-links";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flu-shell-"));
const host = vi.hoisted(() => ({ root: "", script: "", spawned: [] as unknown[] }));
host.root = tmp;

vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => host.root, getVersion: () => "1.0.0", quit: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  shell: {},
}));
vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (cmd: string, args: string[], opts: object) => {
      if (cmd !== process.execPath) return actual.spawn(cmd, args, opts);
      const child = actual.spawn(process.execPath, ["-e", host.script], opts);
      host.spawned.push(child);
      return child;
    },
  };
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("shell links", () => {
  it("round-trips valid instance ids and rejects others", () => {
    expect(instanceFromArgv(["flu.exe", "--allow-file-access-from-files", instanceArg("cmabc_1-2")])).toBe("cmabc_1-2");
    expect(instanceHash("abc")).toBe("#/instances/abc");
    for (const bad of ["", "../x", "a b", "a\"b", "x".repeat(65), "a?b=1"]) {
      expect(instanceFromArgv([`--instance=${bad}`])).toBeNull();
      expect(() => instanceArg(bad)).toThrow();
    }
    expect(instanceFromArgv(["flu.exe"])).toBeNull();
  });

  it("sanitizes shortcut names", () => {
    expect(shortcutFileName("a/b:c")).toBe("a_b_c.lnk");
    expect(shortcutFileName("CON")).toBe("_CON.lnk");
    expect(shortcutFileName("...")).toBe("flu 实例.lnk");
  });

  it("allows only the exact proxy settings link", () => {
    expect(isAllowedExternalUrl("https://example.com")).toBe(true);
    expect(isAllowedExternalUrl("ms-settings:network-proxy")).toBe(true);
    for (const bad of ["ms-settings:", "ms-settings:network-proxy?x=1", "ms-settings:display", "file:///C:/", null]) {
      expect(isAllowedExternalUrl(bad)).toBe(false);
    }
  });
});

describe("update download", () => {
  async function serve(handler: http.RequestListener): Promise<{ url: string; close: () => void }> {
    const server = http.createServer(handler);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    return {
      url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.exe`,
      close: () => { server.closeAllConnections(); server.close(); },
    };
  }
  const leftovers = () => fs.readdirSync(path.join(tmp, "flu-update"));

  it("saves a complete download", async () => {
    const { downloadDesktopUpdate } = await import("../electron/app-update");
    const s = await serve((_q, res) => res.end("payload"));
    const file = await downloadDesktopUpdate(s.url, "ok.exe", () => undefined);
    s.close();
    expect(fs.readFileSync(file, "utf8")).toBe("payload");
    fs.rmSync(file);
  });

  it("rejects when the connection drops mid-body", async () => {
    const { downloadDesktopUpdate } = await import("../electron/app-update");
    const s = await serve((_q, res) => {
      res.writeHead(200, { "content-length": 1000 });
      res.write("part");
      setTimeout(() => res.destroy(), 50);
    });
    await expect(downloadDesktopUpdate(s.url, "cut.exe", () => undefined)).rejects.toThrow();
    s.close();
    expect(leftovers()).toEqual([]);
  });

  it("rejects when the body or headers stall", async () => {
    const { downloadDesktopUpdate } = await import("../electron/app-update");
    const body = await serve((_q, res) => { res.writeHead(200, { "content-length": 1000 }); res.write("part"); });
    await expect(downloadDesktopUpdate(body.url, "stall.exe", () => undefined, 200)).rejects.toThrow(/超时/);
    body.close();
    const silent = await serve(() => undefined);
    await expect(downloadDesktopUpdate(silent.url, "stall.exe", () => undefined, 200)).rejects.toThrow(/超时/);
    silent.close();
    expect(leftovers()).toEqual([]);
  });
});

describe("backend host shutdown", () => {
  beforeEach(() => {
    vi.resetModules();
    host.spawned = [];
    Object.defineProperty(process, "resourcesPath", { value: tmp, configurable: true });
    fs.mkdirSync(path.join(tmp, "backend", "dist"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "backend", "dist", "server.js"), "");
  });

  it("stops gracefully through stdin", async () => {
    const marker = path.join(tmp, "graceful");
    host.script = `process.stdin.on('end',()=>{require('fs').writeFileSync(${JSON.stringify(marker)},process.env.LAUNCHER_HOST_STDIN);process.exit(0)});process.stdin.resume();`;
    const mod = await import("../electron/backend-host");
    await mod.startPackagedBackend();
    await mod.stopPackagedBackend();
    expect(fs.readFileSync(marker, "utf8")).toBe("1");
  }, 15000);

  it("force-kills a backend that ignores the request", async () => {
    host.script = "setInterval(()=>{},1000)";
    const mod = await import("../electron/backend-host");
    await mod.startPackagedBackend();
    await mod.stopPackagedBackend(200);
    const child = host.spawned[0] as ChildProcess;
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
  }, 15000);
});
