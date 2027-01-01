import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { spawn, spawnSync } from "node:child_process";
import fs from "original-fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VERSION = app.getVersion();
const REPO = process.env.UPSTREAM_REPO?.trim() || "flulwh/md3-minecraft-launcher";

interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  notes: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  error: string | null;
}

let mainWindow: BrowserWindow | null = null;
let installedExe: string | null = null;
let pendingUpdate: UpdateInfo | null = null;

function defaultInstallDir(): string {
  const local = process.env.LOCALAPPDATA || app.getPath("home");
  return path.join(local, "Programs", "flu");
}

function payloadDir(): string {
  if (process.env.FLU_PAYLOAD_DIR) return path.resolve(process.env.FLU_PAYLOAD_DIR);
  if (app.isPackaged) return path.join(process.resourcesPath, "payload");
  return path.resolve(__dirname, "../payload");
}

function sendProgress(phase: string, ratio: number, detail: string): void {
  mainWindow?.webContents.send("setup:progress", { phase, ratio, detail });
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((part) => Number(part) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function allowedUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost")) return true;
    if (url.protocol !== "https:") return false;
    return url.hostname === "github.com" || url.hostname.endsWith("githubusercontent.com");
  } catch {
    return false;
  }
}

function getJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    const req = lib.get(url, { headers: { accept: "application/json", "user-agent": "flu-setup" } }, (res) => {
      if ((res.statusCode ?? 500) >= 400) {
        res.resume();
        reject(new Error(`更新源返回 ${res.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as T);
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(12_000, () => {
      req.destroy();
      reject(new Error("检查更新超时"));
    });
  });
}

async function checkUpdate(): Promise<UpdateInfo> {
  const empty: UpdateInfo = {
    currentVersion: VERSION,
    latestVersion: null,
    updateAvailable: false,
    notes: null,
    downloadUrl: null,
    assetName: null,
    error: null,
  };
  try {
    const feed = process.env.UPDATE_FEED_URL?.trim() || process.env.FLU_UPDATE_FEED?.trim();
    if (feed) {
      const data = await getJson<{ version?: string; notes?: string; downloadUrl?: string; assetName?: string }>(feed);
      const latestVersion = data.version?.replace(/^v/i, "") ?? null;
      return {
        ...empty,
        latestVersion,
        updateAvailable: Boolean(latestVersion && compareVersions(latestVersion, VERSION) > 0),
        notes: data.notes ?? null,
        downloadUrl: data.downloadUrl ?? null,
        assetName: data.assetName ?? null,
      };
    }
    const release = await getJson<{
      tag_name?: string;
      body?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    }>(`https://api.github.com/repos/${REPO}/releases/latest`);
    const latestVersion = release.tag_name?.replace(/^v/i, "") ?? null;
    const assets = release.assets ?? [];
    const asset =
      assets.find((item) => /setup/i.test(item.name ?? "") && item.name?.toLowerCase().endsWith(".exe")) ??
      assets.find((item) => /setup/i.test(item.name ?? "") && item.name?.toLowerCase().endsWith(".zip"));
    return {
      ...empty,
      latestVersion,
      updateAvailable: Boolean(latestVersion && compareVersions(latestVersion, VERSION) > 0),
      notes: release.body?.slice(0, 1200) ?? null,
      downloadUrl: asset?.browser_download_url ?? null,
      assetName: asset?.name ?? null,
    };
  } catch (err) {
    return { ...empty, error: err instanceof Error ? err.message : "检查更新失败" };
  }
}

function downloadFile(url: string, dest: string, onRatio: (ratio: number) => void): Promise<void> {
  if (!allowedUrl(url)) return Promise.reject(new Error("更新下载地址不受信任"));
  return new Promise((resolve, reject) => {
    const visit = (current: string, hops: number): void => {
      if (hops > 5) {
        reject(new Error("更新下载重定向过多"));
        return;
      }
      const lib = current.startsWith("https:") ? https : http;
      lib.get(current, { headers: { "user-agent": "flu-setup" } }, (res) => {
        const status = res.statusCode ?? 500;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          visit(new URL(res.headers.location, current).toString(), hops + 1);
          return;
        }
        if (status >= 400) {
          res.resume();
          reject(new Error(`下载失败（${status}）`));
          return;
        }
        const total = Number(res.headers["content-length"] ?? 0);
        let received = 0;
        const out = fs.createWriteStream(dest);
        res.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (total > 0) onRatio(received / total);
        });
        res.pipe(out);
        out.on("finish", () => {
          out.close();
          resolve();
        });
        out.on("error", reject);
      }).on("error", reject);
    };
    visit(url, 0);
  });
}

function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(root);
  return out;
}

async function copyPayload(dest: string): Promise<string> {
  const source = payloadDir();
  const exe = path.join(source, "flu.exe");
  if (!fs.existsSync(exe)) throw new Error(`安装内容不完整，缺少 flu.exe：${source}`);
  fs.mkdirSync(dest, { recursive: true });
  const files = listFiles(source);
  for (let i = 0; i < files.length; i++) {
    const from = files[i]!;
    const to = path.join(dest, path.relative(source, from));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    if (i % 8 === 0 || i === files.length - 1) {
      sendProgress("install", (i + 1) / files.length, `正在写入 ${path.basename(from)}`);
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  fs.writeFileSync(path.join(dest, "flu-install.json"), JSON.stringify({ version: VERSION, installedAt: new Date().toISOString() }, null, 2));
  return path.join(dest, "flu.exe");
}

function createShortcut(linkPath: string, target: string): void {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  const script = [
    "$shell = New-Object -ComObject WScript.Shell",
    `$link = $shell.CreateShortcut(${JSON.stringify(linkPath)})`,
    `$link.TargetPath = ${JSON.stringify(target)}`,
    `$link.WorkingDirectory = ${JSON.stringify(path.dirname(target))}`,
    `$link.IconLocation = ${JSON.stringify(target)}`,
    "$link.Save()",
  ].join("; ");
  const result = spawnSync("powershell.exe", ["-NoProfile", "-Command", script], { windowsHide: true, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr || "无法创建快捷方式");
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 920,
    height: 600,
    resizable: false,
    maximizable: false,
    frame: false,
    show: true,
    backgroundColor: "#f3f3ef",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.on("ready-to-show", () => {
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  });
  const devUrl = app.isPackaged ? null : "http://127.0.0.1:5174";
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadURL(pathToFileURL(path.join(__dirname, "../dist/index.html")).toString());
}

ipcMain.handle("setup:minimize", () => mainWindow?.minimize());
ipcMain.handle("setup:close", () => mainWindow?.close());
ipcMain.handle("setup:state", () => ({
  version: VERSION,
  defaultDir: defaultInstallDir(),
  existing: fs.existsSync(path.join(defaultInstallDir(), "flu.exe")),
}));
ipcMain.handle("setup:pickFolder", async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: "选择安装位置",
    defaultPath: defaultInstallDir(),
    properties: ["openDirectory", "createDirectory"],
  });
  return result.canceled ? null : result.filePaths[0] ?? null;
});
ipcMain.handle("setup:checkUpdate", async () => {
  pendingUpdate = await checkUpdate();
  return pendingUpdate;
});
ipcMain.handle("setup:downloadUpdate", async () => {
  const url = pendingUpdate?.downloadUrl;
  if (!url) throw new Error("没有可下载的安装程序");
  const dir = path.join(app.getPath("temp"), "flu-update");
  fs.mkdirSync(dir, { recursive: true });
  const name = pendingUpdate?.assetName && /^[\w.\-]+\.(?:exe|zip)$/i.test(pendingUpdate.assetName) ? pendingUpdate.assetName : "flu-setup.zip";
  const file = path.join(dir, name);
  await downloadFile(url, file, (ratio) => sendProgress("update", ratio, "正在下载新版本"));
  return file;
});
function findSetupExe(root: string): string | null {
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (/^flu Setup\.exe$/i.test(entry.name)) return full;
    }
  }
  return null;
}

ipcMain.handle("setup:installUpdate", (_e, filePath: string) => {
  const resolved = path.resolve(filePath);
  const root = path.resolve(app.getPath("temp"), "flu-update");
  const inside = resolved.toLowerCase().startsWith(root.toLowerCase() + path.sep);
  if (!inside || !fs.existsSync(resolved)) throw new Error("找不到已下载的安装程序");
  if (resolved.toLowerCase().endsWith(".exe")) {
    spawn(resolved, [], { detached: true, stdio: "ignore" }).unref();
    app.quit();
    return;
  }
  if (!resolved.toLowerCase().endsWith(".zip")) throw new Error("找不到已下载的安装程序");
  const dest = path.join(root, "unpacked");
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const extracted = spawnSync("tar", ["-xf", resolved, "-C", dest], { windowsHide: true, encoding: "utf8" });
  if (extracted.status !== 0) throw new Error(extracted.stderr || "无法解开安装程序");
  const setup = findSetupExe(dest);
  if (!setup) throw new Error("安装包里没有 flu Setup.exe");
  spawn(setup, [], { detached: true, stdio: "ignore", cwd: path.dirname(setup) }).unref();
  app.quit();
});
ipcMain.handle("setup:install", async (_e, dest: string, desktopShortcut: boolean) => {
  const target = path.resolve(dest);
  if (!path.isAbsolute(target)) throw new Error("安装路径无效");
  sendProgress("install", 0.02, "正在准备安装目录");
  installedExe = await copyPayload(target);
  const startMenu = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "flu.lnk");
  createShortcut(startMenu, installedExe);
  if (desktopShortcut) createShortcut(path.join(app.getPath("desktop"), "flu.lnk"), installedExe);
  sendProgress("install", 1, "安装完成");
});
ipcMain.handle("setup:launch", () => {
  if (!installedExe) return;
  spawn(installedExe, [], { detached: true, stdio: "ignore" }).unref();
  app.quit();
});

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
