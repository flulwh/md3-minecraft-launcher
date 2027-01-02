import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ValidationError } from "../../errors/index.js";
import { watchTerracotta } from "./terracotta-watchdog.js";

/** Pinned official Terracotta release. The binary is run unmodified over its local HTTP API. */
export const TERRACOTTA_VERSION = "0.4.2";

interface Bundle {
  classifier: string;
  sha512: string;
  files: Record<string, string>;
}

const BUNDLES: Record<string, Bundle> = {
  x64: {
    classifier: "windows-x86_64",
    sha512: "6a98f524d4f00373696517306af8aa50d01d55ce4eadb27e9e4bc2f882707a0b5f20d5d4c33371d1459dcf5bf144ffed9beb414202d9ccf32b11dbbfcf19d650",
    files: {
      "terracotta-0.4.2-windows-x86_64.exe": "6e98d1f2380ed22fb5a2dd4aafce6c773e9cf69100c8bb8e49e7d6983756bdb9a31f80e06bcfbe5a2742144fe806d3d687dec54d8f09d87c659341f99dd9fd80",
      "VCRUNTIME140.DLL": "3d4b24061f72c0e957c7b04a0c4098c94c8f1afb4a7e159850b9939c7210d73398be6f27b5ab85073b4e8c999816e7804fef0f6115c39cd061f4aaeb4dcda8cf",
    },
  },
  arm64: {
    classifier: "windows-arm64",
    sha512: "fc1077247014ac0c712469498bde2ef7f6d881d5fcb7bdd5e11ebe20218fed365be19afdb8d453a79d77b729f866058522b910741767f4df947faa891434b463",
    files: {
      "terracotta-0.4.2-windows-arm64.exe": "30a15c5c53e5817c5a3634532172559327474741d3b2c7ef4e8a30acc6f59cdcf3570bf5f583e3cbe9e2abc8253e977c1abda1e9f36c88c4e99240da257347d0",
      "VCRUNTIME140.DLL": "5cb5ce114614101d260f4754c09e8a0dd57e4da885ebb96b91e274326f3e1dd95ed0ade9f542f1922fad0ed025e88a1f368e791e1d01fae69718f0ec3c7b98c8",
    },
  },
};

const MIRRORS = [
  "https://gitee.com/burningtnt/Terracotta/releases/download",
  "https://cnb.cool/HMCL-Terracotta/Terracotta/-/releases/download",
  "https://github.com/burningtnt/Terracotta/releases/download",
  "https://alist.8mi.tech/d/mirror/HMCL-Terracotta/Auto",
];

const NODE_LIST_URL = "https://terracotta.glavo.site/nodes";
const MAX_PACKAGE_BYTES = 32 * 1024 * 1024;

export interface TerracottaMember {
  id: string;
  name: string;
  kind: string;
}

export interface TerracottaStatus {
  version: string;
  phase: string;
  ready: boolean;
  room: string | null;
  url: string | null;
  difficulty: string | null;
  message: string | null;
  members: TerracottaMember[];
}

interface RawState {
  state?: string;
  room?: string;
  url?: string;
  difficulty?: string;
  type?: number;
  profiles?: unknown;
}

const EXCEPTION_TEXT = [
  "连不上房主。请确认房间码正确、房主仍在线，然后重试",
  "与房主的连接中断了，房主可能已关闭房间",
  "本机的联机核心意外退出，请重试",
  "房主的联机核心意外退出，请重新创建房间",
  "游戏世界已关闭，房间随之关闭",
  "房主返回了无法识别的数据，双方的联机版本可能不一致",
];

/** Accepts a bare code or a pasted invitation containing one. Terracotta checks the checksum. */
export function normalizeRoomCode(raw: string): string {
  const match = raw.toUpperCase().match(/U\/[0-9A-Z]{4}(?:-[0-9A-Z]{4}){3}/);
  if (!match) throw new ValidationError("房间码格式不正确，应类似 U/XXXX-XXXX-XXXX-XXXX");
  return match[0];
}

export function normalizePlayerName(raw: unknown): string {
  const name = (typeof raw === "string" ? raw : "").replace(/[\u0000-\u001f]/g, "").trim();
  return name.slice(0, 32) || "玩家";
}

function emptyStatus(phase: string): TerracottaStatus {
  return {
    version: TERRACOTTA_VERSION,
    phase,
    ready: false,
    room: null,
    url: null,
    difficulty: null,
    message: null,
    members: [],
  };
}

function mapMembers(raw: unknown): TerracottaMember[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: { machine_id?: unknown; name?: unknown; kind?: unknown } | null) => {
    if (!item || typeof item.name !== "string") return [];
    return [{
      id: typeof item.machine_id === "string" ? item.machine_id : item.name,
      name: item.name,
      kind: typeof item.kind === "string" ? item.kind : "GUEST",
    }];
  });
}

export function mapTerracottaState(raw: RawState): TerracottaStatus {
  const phase = typeof raw.state === "string" ? raw.state : "unknown";
  return {
    version: TERRACOTTA_VERSION,
    phase,
    ready: true,
    room: typeof raw.room === "string" ? raw.room : null,
    url: typeof raw.url === "string" ? raw.url : null,
    difficulty: typeof raw.difficulty === "string" ? raw.difficulty : null,
    message: phase === "exception" ? EXCEPTION_TEXT[raw.type ?? -1] ?? "联机失败，请重试" : null,
    members: mapMembers(raw.profiles),
  };
}

export class TerracottaService {
  private child: ChildProcess | null = null;
  private port: number | null = null;
  private starting: Promise<void> | null = null;
  private nodes: string[] | null = null;
  private stopping: Promise<void> | null = null;

  constructor(private readonly dataDir: string) {}

  private bundle(): Bundle | null {
    return process.platform === "win32" ? BUNDLES[process.arch] ?? null : null;
  }

  private root(): string {
    return path.join(this.dataDir, "terracotta", TERRACOTTA_VERSION);
  }

  private executable(bundle: Bundle): string {
    return path.join(this.root(), `terracotta-${TERRACOTTA_VERSION}-${bundle.classifier}.exe`);
  }

  private portFile(): string {
    return path.join(this.dataDir, "terracotta", "port.json");
  }

  async status(): Promise<TerracottaStatus> {
    const bundle = this.bundle();
    if (!bundle) return emptyStatus("unsupported");
    if (this.starting) return emptyStatus("preparing");
    if (this.port === null) {
      const installed = await fs.access(this.executable(bundle)).then(() => true, () => false);
      return emptyStatus(installed ? "stopped" : "missing");
    }
    try {
      return await this.readState();
    } catch {
      if (await this.probe(this.port)) throw new Error("读不到陶瓦联机状态");
      this.port = null;
      return emptyStatus("stopped");
    }
  }

  async prepare(): Promise<TerracottaStatus> {
    await this.ensureRunning();
    return this.readState();
  }

  async host(player: unknown): Promise<TerracottaStatus> {
    await this.ensureIdle();
    await this.call("/state/scanning", { player: normalizePlayerName(player) });
    return this.readState();
  }

  async join(room: string, player: unknown): Promise<TerracottaStatus> {
    const code = normalizeRoomCode(room);
    await this.ensureIdle();
    await this.call("/state/guesting", { room: code, player: normalizePlayerName(player) });
    return this.readState();
  }

  async idle(): Promise<TerracottaStatus> {
    if (this.port === null) return this.status();
    await this.call("/state/ide");
    return this.readState();
  }

  /** Permanently shuts the service down. An instance owned by another launcher is left alone. */
  stop(): Promise<void> {
    this.stopping ??= (async () => {
      const port = this.port;
      const child = this.child;
      this.port = null;
      this.child = null;
      if (!child || !isAlive(child)) return;
      if (port !== null) {
        const idled = await fetch(`http://127.0.0.1:${port}/state/ide`, { signal: AbortSignal.timeout(1500) })
          .then((res) => res.ok, () => false);
        // Windows ends EasyTier asynchronously after Terracotta drops it.
        if (idled) await delay(200);
      }
      if (!isAlive(child)) return;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill();
      });
    })();
    return this.stopping;
  }

  /** Terracotta only accepts a new room from the waiting state. */
  private async ensureIdle(): Promise<void> {
    await this.ensureRunning();
    const { phase } = await this.readState();
    if (phase === "exception") await this.call("/state/ide");
    else if (phase !== "waiting") throw new ValidationError("请先结束当前联机");
  }

  private async ensureRunning(): Promise<void> {
    if (this.stopping) throw new Error("启动器正在退出");
    if (this.starting) return this.starting;
    if (this.port !== null && (await this.probe(this.port))) return;
    this.starting ??= this.start().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async start(): Promise<void> {
    const bundle = this.bundle();
    if (!bundle) throw new ValidationError("当前系统暂不支持陶瓦联机");
    this.child?.kill();
    this.child = null;
    this.port = null;
    await this.install(bundle);
    await fs.rm(this.portFile(), { force: true });
    if (this.stopping) throw new Error("启动器正在退出");

    // On Windows `--hmcl` only relays to a detached `--hmcl2` process. Starting
    // that directly keeps it tied to this backend, so it exits with the launcher.
    const startedAt = Date.now();
    const child = spawn(this.executable(bundle), ["--hmcl2", this.portFile()], {
      cwd: this.root(),
      windowsHide: true,
      stdio: "ignore",
    });
    let failed = false;
    child.once("error", () => { failed = true; });
    child.unref();
    this.child = child;
    if (child.pid) watchTerracotta(child.pid, this.executable(bundle), startedAt);

    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      if (this.stopping) throw new Error("启动器正在退出");
      const port = await this.readPortFile();
      if (port !== null && (await this.probe(port))) {
        if (this.stopping) throw new Error("启动器正在退出");
        // Another launcher's Terracotta already holds the global lock: our
        // process only reported that port and is exiting.
        if (!(await ownsWorkingDir(child.pid, startedAt))) this.child = null;
        if (this.stopping) throw new Error("启动器正在退出");
        this.port = port;
        return;
      }
      if (failed || child.exitCode !== null) {
        this.child = null;
        throw new Error("陶瓦联机启动失败，请检查是否被安全软件拦截");
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    child.kill();
    this.child = null;
    throw new Error("陶瓦联机启动超时");
  }

  private async install(bundle: Bundle): Promise<void> {
    if (await this.filesMatch(bundle)) return;
    await fs.mkdir(this.root(), { recursive: true });
    const archive = path.join(this.root(), "package.tar.gz");
    const name = `terracotta-${TERRACOTTA_VERSION}-${bundle.classifier}-pkg.tar.gz`;
    try {
      for (const mirror of MIRRORS) {
        try {
          const data = await download(`${mirror}/v${TERRACOTTA_VERSION}/${name}`);
          if (sha512(data) !== bundle.sha512) continue;
          await fs.writeFile(archive, data);
          await extractTarGz(this.root());
          if (await this.filesMatch(bundle)) return;
        } catch {
          // Try the next mirror.
        }
      }
      throw new Error("陶瓦联机下载失败，请检查网络后重试");
    } finally {
      await fs.rm(archive, { force: true }).catch(() => undefined);
    }
  }

  private async filesMatch(bundle: Bundle): Promise<boolean> {
    try {
      for (const [name, expected] of Object.entries(bundle.files)) {
        if (sha512(await fs.readFile(path.join(this.root(), name))) !== expected) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  private async readPortFile(): Promise<number | null> {
    try {
      const { port } = JSON.parse(await fs.readFile(this.portFile(), "utf8")) as { port?: unknown };
      return typeof port === "number" && Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
    } catch {
      return null;
    }
  }

  private async probe(port: number | null): Promise<boolean> {
    if (port === null) return false;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/meta`, { signal: AbortSignal.timeout(3000) });
      const meta = (await res.json()) as { easytier_version?: unknown };
      return res.ok && typeof meta.easytier_version === "string";
    } catch {
      return false;
    }
  }

  private async readState(): Promise<TerracottaStatus> {
    if (this.port === null) throw new Error("陶瓦联机还没启动");
    const res = await fetch(`http://127.0.0.1:${this.port}/state`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error("读不到陶瓦联机状态");
    return mapTerracottaState((await res.json()) as RawState);
  }

  private async call(pathname: string, query?: Record<string, string>): Promise<void> {
    if (this.port === null) throw new Error("陶瓦联机还没启动");
    let search = "";
    if (query) {
      const pairs: Array<[string, string]> = Object.entries(query);
      for (const node of await this.publicNodes()) pairs.push(["public_nodes", node]);
      search = `?${pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
    }
    if (this.stopping || this.port === null) throw new Error("陶瓦联机还没启动");
    const res = await fetch(`http://127.0.0.1:${this.port}${pathname}${search}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new ValidationError(pathname.endsWith("guesting") ? "房间码无效，请检查是否输错" : "陶瓦联机拒绝了这次操作");
    }
  }

  private async publicNodes(): Promise<string[]> {
    if (this.nodes) return this.nodes;
    try {
      const res = await fetch(NODE_LIST_URL, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return [];
      const body = (await res.json()) as Array<{ url?: unknown }>;
      this.nodes = Array.isArray(body)
        ? body.map((item) => item?.url).filter((url): url is string => typeof url === "string" && /^[a-z]+:\/\//i.test(url))
        : [];
      return this.nodes;
    } catch {
      return [];
    }
  }
}

function isAlive(child: ChildProcess): boolean {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Only the process that actually serves creates `<temp>\terracotta\<timestamp>-<pid>`. */
export async function ownsWorkingDir(pid: number | undefined, startedAt: number, root = path.join(os.tmpdir(), "terracotta")): Promise<boolean> {
  if (!pid) return false;
  const pattern = new RegExp(`^\\d{4}(-\\d{2}){5}-${pid}$`);
  const names = await fs.readdir(root).catch(() => [] as string[]);
  for (const name of names) {
    if (!pattern.test(name)) continue;
    const stat = await fs.stat(path.join(root, name)).catch(() => null);
    if (stat?.isDirectory() && stat.birthtimeMs >= startedAt - 5000) return true;
  }
  return false;
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_PACKAGE_BYTES) throw new Error("package too large");
  return Buffer.from(await res.arrayBuffer());
}

function sha512(data: Buffer): string {
  return createHash("sha512").update(data).digest("hex");
}

function extractTarGz(dir: string): Promise<void> {
  // Use the system bsdtar with relative paths; GNU tar on PATH misreads "C:".
  const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  return new Promise((resolve, reject) => {
    const child = spawn(tar, ["-xzf", "package.tar.gz"], { cwd: dir, windowsHide: true, stdio: "ignore" });
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error("extract failed"))));
  });
}
