import { JavaRuntime, JavaScanOptions, JavaScanStats } from "../core/java/java-runtime-manager.js";
import { Database } from "../infrastructure/database/database.js";
import { Logger } from "../config/logger.js";

export interface JavaScanResult {
  runtimes: JavaRuntime[];
  scannedAt: number;
  stats?: JavaScanStats;
}

/**
 * API-facing facade over runtime detection with DB persistence so the
 * frontend can render available Javas without re-probing constantly.
 */
export class JavaService {
  private cache: JavaScanResult | null = null;
  private scanInflight: Promise<JavaScanResult> | null = null;
  private scanInflightDeep = false;

  constructor(
    private readonly manager: import("../core/java/java-runtime-manager.js").JavaRuntimeManager,
    private readonly db: Database,
    private readonly logger: Logger,
  ) {}

  async scan(options: JavaScanOptions = {}): Promise<JavaScanResult> {
    const deep = options.deep === true;
    if (this.scanInflight && (!deep || this.scanInflightDeep)) {
      return this.scanInflight;
    }
    const run = this.scanInternal(options).finally(() => {
      if (this.scanInflight === run) {
        this.scanInflight = null;
        this.scanInflightDeep = false;
      }
    });
    this.scanInflight = run;
    this.scanInflightDeep = deep;
    return run;
  }

  private async scanInternal(options: JavaScanOptions = {}): Promise<JavaScanResult> {
    const detection = await this.manager.detectAllDetailed(options);
    const detected = detection.runtimes;

    // Merge manually-added (explicit) runtimes from the database so they
    // survive cache invalidation and re-scans.
    const explicitRows = await this.db.client.javaRuntimeRecord.findMany({
      where: { source: "explicit" },
    });
    const pathKey = (p: string): string => process.platform === "win32" ? p.toLowerCase() : p;
    const detectedByPath = new Map(detected.map((r) => [pathKey(r.path), r]));
    const explicitRuntimes: JavaRuntime[] = [];
    for (const row of explicitRows) {
      const detectedRuntime = detectedByPath.get(pathKey(row.path));
      if (detectedRuntime) {
        // A manually saved path must remain removable even if discovered by scan.
        detectedRuntime.source = "explicit";
        detectedRuntime.path = row.path;
        continue;
      }
      // Re-probe to get fresh version/arch info; skip if the binary is gone.
      try {
        const rt = await this.manager.probeExplicitPath(row.path);
        explicitRuntimes.push(rt);
      } catch {
        this.logger.debug({ path: row.path }, "explicit java probe failed; keeping DB record");
        explicitRuntimes.push({
          path: row.path,
          majorVersion: row.majorVersion,
          architecture: row.architecture,
          ...(row.vendor ? { vendor: row.vendor } : {}),
          ...(row.versionString ? { versionString: row.versionString } : {}),
          source: "explicit",
          available: false,
        });
      }
    }

    const runtimes = [...detected, ...explicitRuntimes];
    // Paths are case-insensitive on Windows; preserve distinct Unix paths.
    const byPath = new Map<string, JavaRuntime>();
    for (const rt of runtimes) byPath.set(pathKey(rt.path), rt);
    const unique = [...byPath.values()].sort((a, b) => b.majorVersion - a.majorVersion);

    for (const rt of detected) {
      await this.db.client.javaRuntimeRecord.upsert({
        where: { path: rt.path },
        update: {
          majorVersion: rt.majorVersion,
          architecture: rt.architecture,
          ...(rt.vendor !== undefined ? { vendor: rt.vendor } : {}),
          ...(rt.versionString !== undefined ? { versionString: rt.versionString } : {}),
          lastVerifiedAt: new Date(),
        },
        create: {
          path: rt.path,
          majorVersion: rt.majorVersion,
          architecture: rt.architecture,
          vendor: rt.vendor ?? null,
          versionString: rt.versionString ?? null,
        },
      });
    }

    this.cache = {
      runtimes: unique,
      scannedAt: Date.now(),
      stats: { ...detection.stats, unique: unique.length },
    };
    this.logger.info(
      { count: unique.length, durationMs: detection.stats.durationMs, deep: detection.stats.deep },
      "java scan complete",
    );
    return this.cache;
  }

  async list(): Promise<JavaRuntime[]> {
    if (this.cache && Date.now() - this.cache.scannedAt < 5 * 60_000) {
      return this.cache.runtimes;
    }
    // Concurrent GET /java/runtimes calls share one in-flight scan.
    return (await this.scan()).runtimes;
  }

  /** Validates an explicit Java path by probing `java -version`. */
  async validatePath(javaPath: string): Promise<JavaRuntime> {
    return this.manager.probeExplicitPath(javaPath);
  }

  /**
   * Validates and persists a manually-added Java path with `source: "explicit"`.
   * Returns the probed runtime info.  Throws if the path is not a working Java.
   */
  async addExplicit(javaPath: string): Promise<JavaRuntime> {
    const rt = await this.manager.probeExplicitPath(javaPath);

    await this.db.client.javaRuntimeRecord.upsert({
      where: { path: rt.path },
      update: {
        majorVersion: rt.majorVersion,
        architecture: rt.architecture,
        vendor: rt.vendor ?? null,
        versionString: rt.versionString ?? null,
        source: "explicit",
        lastVerifiedAt: new Date(),
      },
      create: {
        path: rt.path,
        majorVersion: rt.majorVersion,
        architecture: rt.architecture,
        vendor: rt.vendor ?? null,
        versionString: rt.versionString ?? null,
        source: "explicit",
      },
    });

    // Invalidate cache so the next list() call includes the new entry.
    this.cache = null;

    this.logger.info({ path: rt.path, majorVersion: rt.majorVersion }, "explicit java added");
    return rt;
  }

  /** Removes a manually-added Java path from the database. */
  async removeExplicit(javaPath: string): Promise<void> {
    await this.db.client.javaRuntimeRecord.deleteMany({
      where: { path: javaPath, source: "explicit" },
    });
    this.cache = null;
    this.logger.info({ path: javaPath }, "explicit java removed");
  }

  /** Resolves the java binary to use, honouring an explicit override first. */
  async resolveForLaunch(opts: {
    explicitPath?: string | null;
    requiredMajor?: number;
  }): Promise<JavaRuntime> {
    if (opts.explicitPath) {
      return this.manager.probeExplicitPath(opts.explicitPath);
    }
    // Re-probe cached candidates at launch: files can disappear or change
    // during the scan cache lifetime. Try the next compatible candidate.
    const candidates = (await this.list()).filter((rt) => rt.available !== false);
    while (candidates.length > 0) {
      const selected = this.manager.selectForRequirement(candidates, opts.requiredMajor);
      try {
        const fresh = await this.manager.probeExplicitPath(selected.path);
        if (opts.requiredMajor !== undefined && fresh.majorVersion < opts.requiredMajor) {
          throw new Error("Java version changed since scan");
        }
        return { ...fresh, source: selected.source };
      } catch (err) {
        this.logger.warn({ path: selected.path, err }, "cached Java is no longer usable");
        candidates.splice(candidates.indexOf(selected), 1);
      }
    }
    return this.manager.selectForRequirement([], opts.requiredMajor);
  }

  fallbackMajor(versionId: string): number {
    return this.manager.fallbackMajorFor(versionId);
  }
}
