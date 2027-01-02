import { z } from "zod";
import { Database } from "../infrastructure/database/database.js";
import type { MirrorConfig, MirrorMode } from "../infrastructure/mirror/mirrors.js";
import { ValidationError } from "../errors/index.js";
import { normalizePublicHttpsBase } from "../utils/public-url.js";

export const settingsSchema = z.object({
  downloadConcurrency: z.number().int().min(1).max(64).optional(),
  defaultMemoryMaxMb: z.number().int().min(256).max(65536).optional(),
  memoryAuto: z.boolean().optional(),
  preferredJavaPath: z.string().max(512).nullable().optional(),
  extraJvmArgs: z.array(z.string()).max(128).optional(),
  mirrorMode: z.enum(["auto", "official", "bmclapi", "custom"]).optional(),
  customMirrorBase: z.string().max(512).nullable().optional(),
  microsoftClientId: z.string().max(80).nullable().optional(),
  downloadSpeedLimitKBps: z.number().int().min(0).max(102400).optional(),
  httpProxy: z.string().max(512).nullable().optional(),
});

export type SettingsPayload = z.infer<typeof settingsSchema>;

const MIRROR_MODES = new Set<MirrorMode>(["auto", "official", "bmclapi", "custom"]);

/**
 * Key/value application settings persisted in the Setting table.
 */
export class SettingsService {
  private cached: Promise<SettingsPayload> | null = null;
  private writing = 0;

  constructor(private readonly db: Database) {}

  /** This service is the only writer of the Setting table, so reads are cached. */
  async getAll(): Promise<SettingsPayload> {
    if (this.writing > 0) return this.load();
    let pending = this.cached;
    if (!pending) {
      const loading = this.load();
      pending = this.cached = loading;
      loading.catch(() => { if (this.cached === loading) this.cached = null; });
    }
    const value = await pending;
    const copy = { ...value };
    if (value.extraJvmArgs) copy.extraJvmArgs = [...value.extraJvmArgs];
    return copy;
  }

  private async load(): Promise<SettingsPayload> {
    const rows = await this.db.client.setting.findMany();
    const out: SettingsPayload = {};
    for (const row of rows) {
      try {
        const value: unknown = JSON.parse(row.value);
        if (row.key === "downloadConcurrency" && typeof value === "number") {
          out.downloadConcurrency = value;
        } else if (row.key === "defaultMemoryMaxMb" && typeof value === "number") {
          out.defaultMemoryMaxMb = value;
        } else if (row.key === "memoryAuto" && typeof value === "boolean") {
          out.memoryAuto = value;
        } else if (row.key === "preferredJavaPath") {
          if (value === null || typeof value === "string") out.preferredJavaPath = value;
        } else if (row.key === "extraJvmArgs" && Array.isArray(value)) {
          out.extraJvmArgs = value.filter((v): v is string => typeof v === "string");
        } else if (row.key === "mirrorMode" && typeof value === "string" && MIRROR_MODES.has(value as MirrorMode)) {
          out.mirrorMode = value as MirrorMode;
        } else if (row.key === "customMirrorBase") {
          if (value === null || typeof value === "string") out.customMirrorBase = value;
        } else if (row.key === "microsoftClientId") {
          if (value === null || typeof value === "string") out.microsoftClientId = value;
        } else if (row.key === "downloadSpeedLimitKBps" && typeof value === "number") {
          out.downloadSpeedLimitKBps = value;
        } else if (row.key === "httpProxy") {
          if (value === null || typeof value === "string") out.httpProxy = value;
        }
      } catch {
        /* skip malformed */
      }
    }
    if (out.downloadSpeedLimitKBps === undefined) out.downloadSpeedLimitKBps = 0;
    if (out.httpProxy === undefined) out.httpProxy = null;
    return out;
  }

  /** Returns the active mirror mode, falling back to "auto". */
  async getMirrorMode(): Promise<MirrorMode> {
    const settings = await this.getAll();
    return settings.mirrorMode ?? "auto";
  }

  /** Mode plus the optional custom upstream used by manifest / library fetches. */
  async getMirrorConfig(): Promise<MirrorConfig> {
    const settings = await this.getAll();
    return {
      mode: settings.mirrorMode ?? "auto",
      customBase: settings.customMirrorBase ?? null,
    };
  }

  async update(patch: SettingsPayload): Promise<SettingsPayload> {
    const entries: Array<[string, unknown]> = [];
    if (patch.downloadConcurrency !== undefined) entries.push(["downloadConcurrency", patch.downloadConcurrency]);
    if (patch.defaultMemoryMaxMb !== undefined) entries.push(["defaultMemoryMaxMb", patch.defaultMemoryMaxMb]);
    if (patch.memoryAuto !== undefined) entries.push(["memoryAuto", patch.memoryAuto]);
    if (patch.preferredJavaPath !== undefined) entries.push(["preferredJavaPath", patch.preferredJavaPath]);
    if (patch.extraJvmArgs !== undefined) entries.push(["extraJvmArgs", patch.extraJvmArgs]);
    if (patch.mirrorMode !== undefined) entries.push(["mirrorMode", patch.mirrorMode]);
    if (patch.downloadSpeedLimitKBps !== undefined) entries.push(["downloadSpeedLimitKBps", patch.downloadSpeedLimitKBps]);
    if (patch.httpProxy !== undefined) entries.push(["httpProxy", patch.httpProxy?.trim() || null]);
    if (patch.microsoftClientId !== undefined) {
      const value = patch.microsoftClientId?.trim() || null;
      if (value && !/^[0-9a-fA-F-]{8,80}$/.test(value)) throw new ValidationError("微软 Client ID 格式无效");
      entries.push(["microsoftClientId", value]);
    }
    const current = await this.getAll();
    let nextBase = current.customMirrorBase ?? null;
    if (patch.customMirrorBase !== undefined) {
      if (patch.customMirrorBase === null || patch.customMirrorBase.trim() === "") {
        nextBase = null;
        entries.push(["customMirrorBase", null]);
      } else {
        nextBase = await normalizePublicHttpsBase(patch.customMirrorBase);
        entries.push(["customMirrorBase", nextBase]);
      }
    }
    const nextMode = patch.mirrorMode ?? current.mirrorMode ?? "auto";
    if (nextMode === "custom" && !nextBase) {
      throw new ValidationError("自定义镜像需要填写 HTTPS 上游地址");
    }

    this.writing += 1;
    this.cached = null;
    try {
      for (const [key, value] of entries) {
        const json = JSON.stringify(value);
        await this.db.client.setting.upsert({
          where: { key },
          create: { key, value: json },
          update: { value: json },
        });
      }
    } finally {
      this.writing -= 1;
      this.cached = null;
    }
    return this.getAll();
  }
}
