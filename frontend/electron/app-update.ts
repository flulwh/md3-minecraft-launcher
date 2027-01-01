import { app, BrowserWindow, shell } from "electron";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { stopPackagedBackend } from "./backend-host";

export interface DesktopUpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseNotes: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number | null;
  checkedAt: string;
  error: string | null;
}

export interface UpdateProgress {
  received: number;
  total: number | null;
  filePath: string | null;
}

const REPO = process.env.UPSTREAM_REPO?.trim() || "flulwh/md3-minecraft-launcher";

export function isAllowedDownloadUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost")) return true;
    if (url.protocol !== "https:") return false;
    return (
      url.hostname === "github.com" ||
      url.hostname === "objects.githubusercontent.com" ||
      url.hostname.endsWith(".githubusercontent.com")
    );
  } catch {
    return false;
  }
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(/[.-]/).map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  const pb = b.replace(/^v/i, "").split(/[.-]/).map((part) => (/^\d+$/.test(part) ? Number(part) : part));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined && y === undefined) return 0;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return x < y ? -1 : 1;
    } else if (String(x) !== String(y)) {
      return String(x) < String(y) ? -1 : 1;
    }
  }
  return 0;
}

function getJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    const req = lib.get(url, { headers: { accept: "application/json", "user-agent": "flu-launcher" } }, (res) => {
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

export async function checkDesktopUpdate(currentVersion = app.getVersion()): Promise<DesktopUpdateInfo> {
  const empty: DesktopUpdateInfo = {
    currentVersion,
    latestVersion: null,
    updateAvailable: false,
    releaseNotes: null,
    downloadUrl: null,
    assetName: null,
    assetSize: null,
    checkedAt: new Date().toISOString(),
    error: null,
  };
  try {
    const feed = process.env.UPDATE_FEED_URL?.trim() || process.env.FLU_UPDATE_FEED?.trim();
    if (feed) {
      const data = await getJson<{
        version?: string;
        notes?: string;
        downloadUrl?: string;
        assetName?: string;
        assetSize?: number;
      }>(feed);
      const latestVersion = data.version?.replace(/^v/i, "") ?? null;
      return {
        ...empty,
        latestVersion,
        updateAvailable: Boolean(latestVersion && compareVersions(latestVersion, currentVersion) > 0),
        releaseNotes: data.notes ?? null,
        downloadUrl: data.downloadUrl ?? null,
        assetName: data.assetName ?? null,
        assetSize: typeof data.assetSize === "number" ? data.assetSize : null,
      };
    }
    const release = await getJson<{
      tag_name?: string;
      body?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    }>(`https://api.github.com/repos/${REPO}/releases/latest`);
    const latestVersion = release.tag_name?.replace(/^v/i, "") ?? null;
    const assets = release.assets ?? [];
    const installer =
      assets.find((asset) => /setup|install/i.test(asset.name ?? "") && asset.name?.toLowerCase().endsWith(".exe")) ??
      assets.find((asset) => /setup|install/i.test(asset.name ?? "") && asset.name?.toLowerCase().endsWith(".zip")) ??
      assets.find((asset) => asset.name?.toLowerCase().endsWith(".exe"));
    return {
      ...empty,
      latestVersion,
      updateAvailable: Boolean(latestVersion && compareVersions(latestVersion, currentVersion) > 0),
      releaseNotes: release.body?.slice(0, 2000) ?? null,
      downloadUrl: installer?.browser_download_url ?? null,
      assetName: installer?.name ?? null,
      assetSize: typeof installer?.size === "number" ? installer.size : null,
    };
  } catch (err) {
    return { ...empty, error: err instanceof Error ? err.message : "检查更新失败" };
  }
}

export function downloadDesktopUpdate(
  url: string,
  assetName: string | null,
  onProgress: (progress: UpdateProgress) => void,
): Promise<string> {
  if (!isAllowedDownloadUrl(url)) return Promise.reject(new Error("更新下载地址不受信任"));
  const dir = path.join(app.getPath("temp"), "flu-update");
  fs.mkdirSync(dir, { recursive: true });
  const fileName = (assetName && /^[\w.\-]+\.(?:exe|zip)$/i.test(assetName) ? assetName : "flu-setup.zip");
  const filePath = path.join(dir, fileName);

  return new Promise((resolve, reject) => {
    const visit = (current: string, redirects: number): void => {
      if (redirects > 5) {
        reject(new Error("更新下载重定向过多"));
        return;
      }
      const lib = current.startsWith("https:") ? https : http;
      const req = lib.get(current, { headers: { "user-agent": "flu-launcher" } }, (res) => {
        const status = res.statusCode ?? 500;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location) {
          res.resume();
          visit(new URL(location, current).toString(), redirects + 1);
          return;
        }
        if (status >= 400) {
          res.resume();
          reject(new Error(`下载失败（${status}）`));
          return;
        }
        const totalHeader = res.headers["content-length"];
        const total = totalHeader ? Number(totalHeader) : null;
        let received = 0;
        const out = fs.createWriteStream(filePath);
        res.on("data", (chunk: Buffer) => {
          received += chunk.length;
          onProgress({ received, total: Number.isFinite(total) ? total : null, filePath });
        });
        res.pipe(out);
        out.on("finish", () => {
          out.close();
          onProgress({ received, total: Number.isFinite(total) ? total : received, filePath });
          resolve(filePath);
        });
        out.on("error", reject);
      });
      req.on("error", reject);
    };
    visit(url, 0);
  });
}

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

function launchDownloadedInstaller(filePath: string): void {
  if (filePath.toLowerCase().endsWith(".exe")) {
    spawn(filePath, [], { detached: true, stdio: "ignore", windowsHide: false }).unref();
    return;
  }
  if (!filePath.toLowerCase().endsWith(".zip")) throw new Error("找不到已下载的安装程序");
  const dest = path.join(path.dirname(filePath), "unpacked");
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const extracted = spawnSync("tar", ["-xf", filePath, "-C", dest], { windowsHide: true, encoding: "utf8" });
  if (extracted.status !== 0) throw new Error(extracted.stderr || "无法解开安装程序");
  const setup = findSetupExe(dest);
  if (!setup) throw new Error("安装包里没有 flu Setup.exe");
  spawn(setup, [], { detached: true, stdio: "ignore", windowsHide: false, cwd: path.dirname(setup) }).unref();
}

export async function installDesktopUpdate(filePath: string): Promise<void> {
  const resolved = path.resolve(filePath);
  const tempRoot = path.resolve(app.getPath("temp"), "flu-update");
  const allowed = resolved.toLowerCase().endsWith(".exe") || resolved.toLowerCase().endsWith(".zip");
  if (!resolved.toLowerCase().startsWith(tempRoot.toLowerCase() + path.sep) || !allowed || !fs.existsSync(resolved)) {
    throw new Error("找不到已下载的安装程序");
  }
  stopPackagedBackend();
  launchDownloadedInstaller(resolved);
  for (const win of BrowserWindow.getAllWindows()) win.close();
  app.quit();
}

export function openUpdateFolder(filePath: string): void {
  shell.showItemInFolder(filePath);
}
