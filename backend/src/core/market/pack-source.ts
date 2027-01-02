import fs from "node:fs";
import path from "node:path";
import { lazyRequest as request } from "../../infrastructure/http/undici-lazy.js";
import { ValidationError } from "../../errors/index.js";
import { assertPublicHttpsUrl } from "../../utils/public-url.js";

export type PackSource =
  | { kind: "url"; url: string }
  | { kind: "modrinth"; id: string; versionId?: string }
  | { kind: "curseforge"; id: string; versionId?: string }
  | { kind: "technic"; slug: string }
  | { kind: "ftb"; id: string; versionId?: string };

const MAX_PACK_BYTES = 512 * 1024 * 1024;
const MAX_REDIRECTS = 5;

/** Parses a pasted URL, project id, or `provider:id` token. */
export function parsePackSource(input: string): PackSource {
  const raw = input.trim();
  if (!raw) throw new ValidationError("请输入整合包链接或项目 ID");

  const prefixed = raw.match(/^(modrinth|curseforge|cf|mr|technic|ftb):(.+)$/i);
  if (prefixed) {
    const provider = prefixed[1]!.toLowerCase();
    const id = prefixed[2]!.trim();
    if (!id) throw new ValidationError("项目 ID 不能为空");
    if (provider === "technic") return { kind: "technic", slug: id };
    if (provider === "ftb") {
      const [packId, versionId] = id.split("/");
      if (!packId || !/^\d+$/.test(packId)) throw new ValidationError("FTB 整合包 ID 无效");
      return { kind: "ftb", id: packId, ...(versionId && /^\d+$/.test(versionId) ? { versionId } : {}) };
    }
    return provider === "modrinth" || provider === "mr"
      ? { kind: "modrinth", id }
      : { kind: "curseforge", id };
  }

  if (/^\d+$/.test(raw)) return { kind: "curseforge", id: raw };

  if (/^https:\/\//i.test(raw)) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ValidationError("链接格式无效");
    }
    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);

    if (host === "modrinth.com" || host === "www.modrinth.com") {
      const kind = parts[0];
      const slug = parts[1];
      if ((kind === "modpack" || kind === "project") && slug) {
        const versionId = parts[2] === "version" ? parts[3] : undefined;
        return { kind: "modrinth", id: decodeURIComponent(slug), ...(versionId ? { versionId } : {}) };
      }
    }
    if (host === "cdn.modrinth.com" || host.endsWith(".modrinth.com")) {
      return { kind: "url", url: url.toString() };
    }
    if (host === "technicpack.net" || host === "www.technicpack.net") {
      const packIndex = parts.indexOf("modpack");
      const slug = packIndex >= 0 ? parts[packIndex + 1] : undefined;
      if (slug) return { kind: "technic", slug: decodeURIComponent(slug).replace(/\.\d+$/, "") };
    }
    if (host === "feed-the-beast.com" || host === "www.feed-the-beast.com" || host === "modpacks.ch" || host.endsWith(".modpacks.ch")) {
      const packIndex = parts.findIndex((part) => part === "modpacks" || part === "modpack");
      const id = packIndex >= 0 ? parts[packIndex + 1] : undefined;
      const versionId = packIndex >= 0 ? parts[packIndex + 2] : undefined;
      const numeric = id?.match(/^(\d+)/)?.[1];
      if (numeric) {
        return { kind: "ftb", id: numeric, ...(versionId && /^\d+$/.test(versionId) ? { versionId } : {}) };
      }
    }
    if (host === "curseforge.com" || host === "www.curseforge.com" || host === "legacy.curseforge.com") {
      const packIndex = parts.indexOf("modpacks");
      const slug = packIndex >= 0 ? parts[packIndex + 1] : undefined;
      if (slug) {
        const filesIndex = parts.indexOf("files");
        const versionId = filesIndex >= 0 ? parts[filesIndex + 1] : undefined;
        return {
          kind: "curseforge",
          id: decodeURIComponent(slug),
          ...(versionId && /^\d+$/.test(versionId) ? { versionId } : {}),
        };
      }
    }
    return { kind: "url", url: url.toString() };
  }

  if (/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(raw)) return { kind: "modrinth", id: raw };
  throw new ValidationError("无法识别的整合包来源，请粘贴链接、项目 slug 或 CurseForge 数字 ID");
}

export function isPackArchiveName(fileName: string): boolean {
  const name = fileName.toLowerCase();
  return name.endsWith(".mrpack") || name.endsWith(".zip");
}

/**
 * Downloads a user-supplied HTTPS archive, following redirects only while every
 * hop remains a public HTTPS URL, and refusing bodies larger than 512 MiB.
 */
export async function downloadPublicPack(url: string, dest: string): Promise<string> {
  let current = (await assertPublicHttpsUrl(url)).toString();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await request(current, {
      method: "GET",
      headers: { "user-agent": "flu-launcher/0.1", accept: "*/*" },
      headersTimeout: 30_000,
      bodyTimeout: 120_000,
    });
    if (res.statusCode >= 301 && res.statusCode <= 308 && typeof res.headers.location === "string") {
      await res.body.dump();
      const next = new URL(res.headers.location, current).toString();
      current = (await assertPublicHttpsUrl(next)).toString();
      continue;
    }
    if (res.statusCode >= 400) {
      await res.body.dump();
      throw new ValidationError(`下载整合包失败（HTTP ${res.statusCode}）`);
    }
    const declared = Number(res.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_PACK_BYTES) {
      await res.body.dump();
      throw new ValidationError("整合包超过 512 MB 上限");
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const file = fs.createWriteStream(dest, { flags: "wx" });
    let written = 0;
    try {
      for await (const chunk of res.body) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        written += buf.length;
        if (written > MAX_PACK_BYTES) {
          throw new ValidationError("整合包超过 512 MB 上限");
        }
        if (!file.write(buf)) {
          await new Promise<void>((resolve, reject) => {
            file.once("drain", resolve);
            file.once("error", reject);
          });
        }
      }
      await new Promise<void>((resolve, reject) => {
        file.end((err: Error | null | undefined) => (err ? reject(err) : resolve()));
      });
    } catch (err) {
      file.destroy();
      await fs.promises.rm(dest, { force: true }).catch(() => undefined);
      throw err;
    }
    const fromUrl = path.basename(new URL(current).pathname);
    return isPackArchiveName(fromUrl) ? fromUrl : "pack.zip";
  }
  throw new ValidationError("下载整合包时重定向次数过多");
}
