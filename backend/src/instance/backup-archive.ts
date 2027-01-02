import fs from "node:fs";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type yauzl from "yauzl";
import type yazl from "yazl";
import { ValidationError } from "../errors/index.js";
import { resolveInside } from "../utils/paths.js";
import { isExcludedPath } from "../utils/game-dir.js";

/**
 * Streaming zip I/O for launcher-created backups. Unlike untrusted imports,
 * these archives are not subject to the import size caps: anything the
 * launcher was able to back up must be restorable. Memory stays bounded
 * because both directions stream.
 */

export interface TreeListing {
  files: Array<{ realPath: string; rel: string }>;
  emptyDirs: string[];
  bytes: number;
}

export async function listTree(
  root: string,
  opts: { topLevel?: string[]; prefix?: string; excluded?: string[] } = {},
): Promise<TreeListing> {
  const listing: TreeListing = { files: [], emptyDirs: [], bytes: 0 };
  const excluded = opts.excluded ?? [];
  const visit = async (name: string, dir: string, relDir: string): Promise<boolean> => {
    const full = path.join(dir, name);
    if (isExcludedPath(excluded, full)) return false;
    const rel = relDir ? `${relDir}/${name}` : name;
    const stat = await fs.promises.lstat(full);
    if (stat.isSymbolicLink()) return false;
    if (stat.isDirectory()) {
      await walk(full, rel);
      return true;
    }
    if (!stat.isFile()) return false;
    listing.files.push({ realPath: full, rel });
    listing.bytes += stat.size;
    return true;
  };
  const walk = async (dir: string, rel: string): Promise<void> => {
    let kept = 0;
    for (const name of await fs.promises.readdir(dir)) {
      if (await visit(name, dir, rel)) kept += 1;
    }
    if (kept === 0 && rel) listing.emptyDirs.push(rel);
  };
  if (opts.topLevel) {
    for (const name of opts.topLevel) await visit(name, root, opts.prefix ?? "");
  } else {
    await walk(root, opts.prefix ?? "");
  }
  return listing;
}

export async function writeArchive(dest: string, listing: TreeListing, marker?: { name: string; body: string }): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const zip = new (require("yazl") as typeof yazl).ZipFile();
  const out = fs.createWriteStream(dest, { flags: "wx" });
  const done = new Promise<void>((resolve, reject) => {
    zip.on("error", (err: Error) => { out.destroy(); reject(err); });
    out.on("error", reject);
    out.on("close", resolve);
  });
  zip.outputStream.pipe(out);
  try {
    if (marker) zip.addBuffer(Buffer.from(marker.body, "utf8"), marker.name);
    for (const dir of listing.emptyDirs) zip.addEmptyDirectory(dir);
    for (const file of listing.files) zip.addFile(file.realPath, file.rel);
    zip.end();
  } catch (err) {
    out.destroy();
    await done.catch(() => undefined);
    throw err;
  }
  await done;
}

export interface OpenArchive {
  entries: yauzl.Entry[];
  readText(entry: yauzl.Entry): Promise<string>;
  extract(entry: yauzl.Entry, base: string, rel: string): Promise<void>;
  close(): Promise<void>;
}

export async function openArchive(file: string): Promise<OpenArchive> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("yauzl") as typeof yauzl).open(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (err, z) =>
      err || !z ? reject(err ?? new Error("cannot open archive")) : resolve(z));
  });
  const close = () => new Promise<void>((resolve) => {
    if (!zip.isOpen) return resolve();
    zip.once("close", () => resolve());
    zip.close();
  });
  let entries: yauzl.Entry[];
  try {
    entries = await new Promise<yauzl.Entry[]>((resolve, reject) => {
      const all: yauzl.Entry[] = [];
      zip.on("entry", (entry: yauzl.Entry) => { all.push(entry); zip.readEntry(); });
      zip.once("end", () => resolve(all));
      zip.once("error", reject);
      zip.readEntry();
    });
  } catch (err) {
    await close();
    throw err;
  }
  const stream = (entry: yauzl.Entry) => new Promise<NodeJS.ReadableStream>((resolve, reject) => {
    zip.openReadStream(entry, (err, s) => err || !s ? reject(err ?? new Error("cannot read entry")) : resolve(s));
  });
  return {
    entries,
    close,
    async readText(entry) {
      if (entry.uncompressedSize > 4 * 1024 * 1024) throw new ValidationError("备份标记文件无效");
      const chunks: Buffer[] = [];
      for await (const chunk of await stream(entry)) chunks.push(chunk as Buffer);
      return Buffer.concat(chunks).toString("utf8");
    },
    async extract(entry, base, rel) {
      const safe = resolveInside(base, rel);
      if (entry.fileName.endsWith("/")) {
        await fs.promises.mkdir(safe, { recursive: true });
        return;
      }
      if (safe === path.resolve(base)) throw new ValidationError("备份包含无效路径");
      await fs.promises.mkdir(path.dirname(safe), { recursive: true });
      let seen = 0;
      const guard = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          seen += chunk.length;
          cb(seen > entry.uncompressedSize ? new ValidationError("备份条目大小与声明不符") : null, chunk);
        },
      });
      await pipeline(await stream(entry), guard, fs.createWriteStream(safe));
    },
  };
}
