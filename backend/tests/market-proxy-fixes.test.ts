import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/utils/public-url.js", async (orig) => ({
  ...(await orig<typeof import("../src/utils/public-url.js")>()),
  assertPublicHttpsUrl: async (url: string) => url,
}));

import { ModrinthProvider } from "../src/core/market/providers/modrinth.provider.js";
import { ModpackInstaller } from "../src/core/market/modpack-installer.js";
import { loaderFromVersionJson } from "../src/core/market/technic-loader.js";
import { ImportManager } from "../src/instance/ImportManager.js";
import { ToolkitService } from "../src/core/toolkit/toolkit-service.js";
import { defaultToolkitState, saveToolkitState } from "../src/core/toolkit/toolkit-state.js";
import { HttpClient } from "../src/infrastructure/http/http-client.js";
import { activeProxy, applyProxy, isLoopbackHost, normalizeProxyUrl } from "../src/infrastructure/http/proxy.js";
import { makeConfig, makeLogger } from "./helpers.js";

const dirs: string[] = [];
const cleanups: Array<() => void> = [];
function temp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), "fixes-")); dirs.push(d); return d; }
afterEach(() => {
  applyProxy(null);
  vi.unstubAllGlobals();
  for (const c of cleanups.splice(0)) c();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function zip(files: Record<string, string | Buffer>): Buffer {
  const z = new AdmZip();
  for (const [name, body] of Object.entries(files)) z.addFile(name, Buffer.from(body));
  return z.toBuffer();
}

describe("Modrinth hybrid projects", () => {
  it("classifies projects with mod loaders as mods unless a data pack is requested", async () => {
    const client = { getJson: async () => ({ id: "t", title: "Terralith", project_type: "mod", loaders: ["datapack", "fabric", "forge"], categories: [] }) };
    const provider = new ModrinthProvider(client as never, makeLogger());
    expect((await provider.getProject("t")).type).toBe("mod");
    expect((await provider.getProject("t", "datapack")).type).toBe("datapack");
  });
});

describe("Technic direct downloads", () => {
  function fixture(archive: Buffer) {
    const root = temp();
    const config = makeConfig({ downloadsDir: root, instancesDir: path.join(root, "i") });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ name: "p", minecraft: "1.12.2", version: "1", url: "https://cdn.example/p.zip" })));
    const create = vi.fn(async (input: object) => ({ id: "n", ...input }));
    const game = path.join(root, "i", "n", ".minecraft");
    const imports = new ImportManager(config, { create, gameDirectory: () => game, delete: vi.fn() } as never, { publish: vi.fn() } as never, makeLogger());
    const downloads = { enqueue: ({ dest }: { dest: string }) => { fs.writeFileSync(dest, archive); return { outcome: Promise.resolve({ status: "completed" }) }; } };
    const installer = new ModpackInstaller(config, {} as never, downloads as never, imports, { start: vi.fn() } as never, makeLogger());
    return { installer, create, game };
  }
  const forge = JSON.stringify({ id: "x", libraries: [{ name: "net.minecraftforge:forge:1.12.2-14.23.5.2860" }] });

  it("detects Forge inside bin/modpack.jar", async () => {
    const f = fixture(zip({ "bin/modpack.jar": zip({ "version.json": forge }), "mods/a.jar": "a" }));
    await f.installer.importSource("technic:p");
    expect(f.create).toHaveBeenCalledWith(expect.objectContaining({ loader: "forge", loaderVersion: "14.23.5.2860" }));
  });

  it("detects the loader from bin/version.json in a wrapped archive", async () => {
    const f = fixture(zip({ "pack/bin/version.json": JSON.stringify({ libraries: [{ name: "net.fabricmc:fabric-loader:0.15.0" }] }), "pack/mods/a.jar": "a" }));
    await f.installer.importSource("technic:p");
    expect(f.create).toHaveBeenCalledWith(expect.objectContaining({ loader: "fabric", loaderVersion: "0.15.0" }));
    expect(fs.existsSync(path.join(f.game, "mods", "a.jar"))).toBe(true);
  });

  it("fails clearly when a modded pack has no recognisable loader", async () => {
    const f = fixture(zip({ "mods/a.jar": "a" }));
    await expect(f.installer.importSource("technic:p")).rejects.toThrow(/无法识别/);
    expect(f.create).not.toHaveBeenCalled();
  });

  it("reads loader versions from game arguments and keeps Forge branch suffixes", () => {
    expect(loaderFromVersionJson({ arguments: { game: ["--fml.neoForgeVersion", "21.1.1"] } }, "1.21.1")).toEqual({ loader: "neoforge", loaderVersion: "21.1.1" });
    expect(loaderFromVersionJson({ libraries: [{ name: "net.minecraftforge:forge:1.7.10-10.13.4.1614-1.7.10" }] }, "1.7.10")?.loaderVersion).toBe("1.7.10-10.13.4.1614-1.7.10");
  });
});

describe("HTTP proxy", () => {
  async function listen(server: net.Server) {
    const sockets = new Set<net.Socket>();
    server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    cleanups.push(() => { for (const s of sockets) s.destroy(); server.close(); });
    return (server.address() as net.AddressInfo).port;
  }

  it("routes HttpClient and fetch through the restored proxy but bypasses loopback", async () => {
    const origin = await listen(http.createServer((req, res) => res.end(JSON.stringify({ host: req.headers.host }))));
    const seen: string[] = [];
    const proxy = http.createServer((req, res) => { seen.push(req.url ?? ""); res.end(JSON.stringify({ host: "proxied" })); });
    proxy.on("connect", (req, socket) => {
      seen.push(req.url ?? "");
      const upstream = net.connect(origin, "127.0.0.1", () => {
        socket.write("HTTP/1.1 200 OK\r\n\r\n");
        upstream.pipe(socket); socket.pipe(upstream);
      });
      upstream.on("error", () => socket.destroy());
      socket.on("error", () => upstream.destroy());
      socket.on("close", () => upstream.destroy());
    });
    const proxyUrl = `http://127.0.0.1:${await listen(proxy)}`;

    const config = makeConfig({ dataDir: temp() });
    config.env = { ...config.env, HTTP_TIMEOUT_MS: 5000 };
    saveToolkitState(config.dataDir, { ...defaultToolkitState(), httpProxy: proxyUrl });
    const toolkit = new ToolkitService({ config, logger: makeLogger(), settings: { update: async () => ({}) } } as never);

    const client = new HttpClient(config);
    await client.getJson("http://one.invalid/a", { retries: 0 });
    await (await fetch("http://two.invalid/b")).json();
    expect(seen.join(" ")).toContain("one.invalid");
    expect(seen.join(" ")).toContain("two.invalid");

    seen.length = 0;
    await client.getJson(`http://127.0.0.1:${origin}/`, { retries: 0 });
    await (await fetch(`http://localhost:${origin}/`)).json();
    expect(seen).toEqual([]);

    await toolkit.run("proxy.set", { url: "" });
    expect(activeProxy()).toBeNull();
  });

  it("validates proxy addresses and recognises loopback hosts", () => {
    expect(normalizeProxyUrl("127.0.0.1:7890")).toBe("http://127.0.0.1:7890/");
    expect(() => normalizeProxyUrl("socks5://127.0.0.1:1080")).toThrow();
    for (const h of ["localhost", "127.0.0.1", "127.1.2.3", "[::1]"]) expect(isLoopbackHost(h)).toBe(true);
    expect(isLoopbackHost("example.com")).toBe(false);
  });
});
