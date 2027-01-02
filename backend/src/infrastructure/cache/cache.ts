import fs from "node:fs";
import path from "node:path";
import { AppConfig } from "../../config/env.js";
import { HttpClient } from "../http/http-client.js";

interface MemoryEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 512;
const PRUNE_INTERVAL_MS = 60_000;

/** TTL cache bounded by entry count; least recently used entries go first. */
export class MemoryCache {
  private readonly store = new Map<string, MemoryEntry<unknown>>();
  private lastPrune = Date.now();

  constructor(private readonly maxEntries = DEFAULT_MAX_ENTRIES) {}

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    const now = Date.now();
    this.store.delete(key);
    if (now - this.lastPrune > PRUNE_INTERVAL_MS || this.store.size >= this.maxEntries) {
      this.pruneExpired(now);
      this.lastPrune = now;
    }
    while (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next();
      if (oldest.done) break;
      this.store.delete(oldest.value);
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }

  /** Drops expired entries and returns how many were removed. */
  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (now > entry.expiresAt) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

/**
 * Disk-backed JSON cache used to keep the launcher usable while offline.
 */
export class DiskCache {
  private lastWrite: { file: string; data: unknown; size: number; mtimeMs: number } | null = null;

  constructor(private readonly dir: string) {}

  private fileFor(key: string): string {
    const safe = key.replace(/[^a-zA-Z0-9._-]/g, "_");
    return path.join(this.dir, `${safe}.json`);
  }

  get<T>(key: string): T | undefined {
    try {
      const file = this.fileFor(key);
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { storedAt: number; data: T };
      return raw.data;
    } catch {
      return undefined;
    }
  }

  set<T>(key: string, data: T): void {
    try {
      const file = this.fileFor(key);
      const body = JSON.stringify({ storedAt: Date.now(), data });
      try {
        fs.writeFileSync(file, body);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(file, body);
      }
    } catch {
      // disk cache is best-effort
    }
  }

  /** Like set(), but skips rewriting the same object while the file is untouched. */
  setIfChanged<T>(key: string, data: T): void {
    const file = this.fileFor(key);
    try {
      const last = this.lastWrite;
      if (last && last.file === file && last.data === data) {
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat && stat.size === last.size && stat.mtimeMs === last.mtimeMs) return;
      }
      this.lastWrite = null;
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ storedAt: Date.now(), data }));
      const stat = fs.statSync(file);
      this.lastWrite = { file, data, size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
      // disk cache is best-effort
    }
  }
}

export class CachedFetcher {
  private readonly memory = new MemoryCache();

  constructor(
    private readonly http: HttpClient,
    private readonly disk: DiskCache,
    private readonly memoryTtlMs = 10 * 60_000,
  ) {}

  async getJsonWithCache<T>(
    url: string,
    key: string,
    opts?: { memoryTtlMs?: number; validate?: (data: T) => boolean },
  ): Promise<{ data: T; source: "memory" | "disk" | "network" }> {
    const mem = this.memory.get<T>(key);
    if (mem !== undefined) return { data: mem, source: "memory" };

    try {
      const data = await this.http.getJson<T>(url);
      if (!opts?.validate || opts.validate(data)) {
        this.memory.set(key, data, opts?.memoryTtlMs ?? this.memoryTtlMs);
        this.disk.set(key, data);
        return { data, source: "network" };
      }
      throw new Error("network payload failed validation");
    } catch {
      const stale = this.disk.get<T>(key);
      if (stale !== undefined) return { data: stale, source: "disk" };
      throw new Error(
        `Failed to fetch '${key}' and no cached copy available (offline?)`,
      );
    }
  }

  invalidateMemory(): void {
    this.memory.clear();
  }

  /** Reads a key directly from the disk cache without hitting the network. */
  getFromDisk<T>(key: string): T | undefined {
    return this.disk.get<T>(key);
  }

  /** Persists a value to the disk cache under the given key (best-effort). */
  writeDisk<T>(key: string, data: T): void {
    this.disk.set(key, data);
  }

  writeDiskIfChanged<T>(key: string, data: T): void {
    this.disk.setIfChanged(key, data);
  }
}

export function createCachedFetcher(http: HttpClient, config: AppConfig): CachedFetcher {
  return new CachedFetcher(http, new DiskCache(config.cacheDir));
}
