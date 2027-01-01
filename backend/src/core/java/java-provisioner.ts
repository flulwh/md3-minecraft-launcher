import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "../../config/env.js";
import { Logger } from "../../config/logger.js";
import { DownloadError, ValidationError } from "../../errors/index.js";
import { ExtractBudget } from "../../utils/zip-safety.js";
import { resolveInside } from "../../utils/paths.js";
import { checkJavaCompatibility, recommendedMajorForVersion, requiredMajorForVersion } from "./java-compatibility-engine.js";
import type { JavaRuntime } from "./java-runtime-manager.js";
import type { JavaService } from "../../services/java-service.js";

export const MANAGED_JAVA_MAJORS = [8, 11, 17, 21, 25] as const;

export interface ManagedJavaRelease {
  major: number;
  releaseName: string;
  fileName: string;
  url: string;
  checksum: string;
  size: number;
}

export interface JavaEnsureResult {
  minecraftVersion: string;
  requiredMajor: number;
  recommendedMajor: number;
  downloaded: boolean;
  runtime: JavaRuntime;
  compatibility: ReturnType<typeof checkJavaCompatibility>;
}

interface AdoptiumAsset {
  release_name?: string;
  binary?: {
    package?: {
      name?: string;
      link?: string;
      checksum?: string;
      size?: number;
    };
  };
}

function adoptiumOs(): string {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "mac";
  return "linux";
}

function adoptiumArch(): string {
  if (process.arch === "arm64") return "aarch64";
  if (process.arch === "ia32") return "x86";
  return "x64";
}

function javaBinaryName(): string {
  return process.platform === "win32" ? "java.exe" : "java";
}

/** Downloads Eclipse Temurin JREs into the launcher-managed runtimes folder. */
export class JavaProvisioner {
  constructor(
    private readonly config: AppConfig,
    private readonly java: JavaService,
    private readonly logger: Logger,
  ) {}

  catalog(): Array<{ major: number; label: string }> {
    return MANAGED_JAVA_MAJORS.map((major) => ({ major, label: `Temurin JRE ${major}` }));
  }

  async latestRelease(major: number): Promise<ManagedJavaRelease> {
    if (!MANAGED_JAVA_MAJORS.includes(major as (typeof MANAGED_JAVA_MAJORS)[number])) {
      throw new ValidationError(`不支持下载 Java ${major}`);
    }
    const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=${adoptiumArch()}&image_type=jre&os=${adoptiumOs()}&vendor=eclipse`;
    const response = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "flu-launcher" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new DownloadError(`无法查询 Temurin ${major}：HTTP ${response.status}`);
    const assets = await response.json() as AdoptiumAsset[];
    const pack = assets[0]?.binary?.package;
    if (!pack?.link || !pack.checksum || !pack.name) {
      throw new DownloadError(`Temurin ${major} 没有可用的 JRE 压缩包`);
    }
    return {
      major,
      releaseName: assets[0]?.release_name ?? `temurin-${major}`,
      fileName: pack.name,
      url: pack.link,
      checksum: pack.checksum.toLowerCase(),
      size: pack.size ?? 0,
    };
  }

  async remove(major: number): Promise<void> {
    if (!MANAGED_JAVA_MAJORS.includes(major as (typeof MANAGED_JAVA_MAJORS)[number])) {
      throw new ValidationError(`不支持删除 Java ${major}`);
    }
    const destDir = path.join(this.config.runtimesDir, `temurin-${major}`);
    await fs.promises.rm(destDir, { recursive: true, force: true });
    await this.java.scan();
    this.logger.info({ major, path: destDir }, "managed java removed");
  }

  async download(major: number): Promise<JavaRuntime> {
    const existing = await this.findManaged(major);
    if (existing) return existing;

    const release = await this.latestRelease(major);
    await fs.promises.mkdir(this.config.runtimesDir, { recursive: true });
    const destDir = path.join(this.config.runtimesDir, `temurin-${major}`);
    const staging = await fs.promises.mkdtemp(path.join(this.config.runtimesDir, ".java-"));
    const archive = path.join(staging, release.fileName);
    try {
      await this.downloadArchive(release, archive);
      await fs.promises.rm(destDir, { recursive: true, force: true });
      fs.mkdirSync(destDir, { recursive: true });
      await this.extractArchive(archive, destDir);
      const javaPath = this.findJavaBinary(destDir);
      if (!javaPath) throw new DownloadError("下载的 Java 压缩包里没有找到 java 可执行文件");
      await this.java.scan();
      const runtime = await this.java.validatePath(javaPath);
      this.logger.info({ major, path: javaPath, release: release.releaseName }, "managed java installed");
      return { ...runtime, source: "managed" };
    } finally {
      await fs.promises.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async ensureForMinecraft(minecraftVersion: string): Promise<JavaEnsureResult> {
    const requiredMajor = requiredMajorForVersion(minecraftVersion) ?? 8;
    const recommendedMajor = recommendedMajorForVersion(minecraftVersion) ?? requiredMajor;
    const runtimes = await this.java.list();
    const compatible = runtimes.find((runtime) => runtime.available !== false && runtime.majorVersion >= requiredMajor);
    if (compatible) {
      return {
        minecraftVersion,
        requiredMajor,
        recommendedMajor,
        downloaded: false,
        runtime: compatible,
        compatibility: checkJavaCompatibility(minecraftVersion, compatible.majorVersion),
      };
    }
    const target = MANAGED_JAVA_MAJORS.find((major) => major >= recommendedMajor)
      ?? MANAGED_JAVA_MAJORS.find((major) => major >= requiredMajor)
      ?? 21;
    const runtime = await this.download(target);
    const tested = await this.java.validatePath(runtime.path);
    return {
      minecraftVersion,
      requiredMajor,
      recommendedMajor,
      downloaded: true,
      runtime: { ...tested, source: "managed" },
      compatibility: checkJavaCompatibility(minecraftVersion, tested.majorVersion),
    };
  }

  private async findManaged(major: number): Promise<JavaRuntime | null> {
    const runtimes = await this.java.list();
    return runtimes.find((runtime) => runtime.source === "managed" && runtime.majorVersion === major && runtime.available !== false) ?? null;
  }

  private async downloadArchive(release: ManagedJavaRelease, dest: string): Promise<void> {
    const response = await fetch(release.url, {
      headers: { "user-agent": "flu-launcher" },
      redirect: "follow",
      signal: AbortSignal.timeout(180_000),
    });
    if (!response.ok || !response.body) throw new DownloadError(`Java 下载失败：HTTP ${response.status}`);
    const hash = crypto.createHash("sha256");
    const file = fs.createWriteStream(dest);
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 220 * 1024 * 1024) throw new DownloadError("Java 压缩包超过大小限制");
        hash.update(chunk.value);
        if (!file.write(chunk.value)) {
          await new Promise<void>((resolve) => file.once("drain", resolve));
        }
      }
    } finally {
      file.end();
      await new Promise<void>((resolve, reject) => {
        file.on("finish", resolve);
        file.on("error", reject);
      });
    }
    const digest = hash.digest("hex");
    if (digest !== release.checksum) {
      throw new DownloadError("Java 压缩包校验失败");
    }
  }

  private async extractArchive(archive: string, destDir: string): Promise<void> {
    if (!archive.toLowerCase().endsWith(".zip")) {
      throw new DownloadError("当前仅支持解压 zip 格式的托管 Java");
    }
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip(archive);
    const budget = new ExtractBudget();
    for (const entry of zip.getEntries()) {
      budget.reserve(entry);
      const name = entry.entryName.replace(/\\/g, "/");
      if (!name || name.endsWith("/")) continue;
      const target = resolveInside(destDir, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.getData());
    }
  }

  private findJavaBinary(root: string): string | null {
    const wanted = javaBinaryName();
    const stack = [root];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
      catch { continue; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile() && entry.name.toLowerCase() === wanted && path.basename(dir).toLowerCase() === "bin") {
          return full;
        }
      }
    }
    return null;
  }
}
