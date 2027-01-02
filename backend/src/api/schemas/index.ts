import { z } from "zod";

export const yggdrasilLoginSchema = z.object({
  username: z.string().min(1).max(320),
  password: z.string().min(1).max(1024),
  profileName: z.string().max(64).optional(),
});

export const offlineLoginSchema = z.object({
  username: z.string().min(1).max(16),
});

export const microsoftPollSchema = z.object({
  deviceCode: z.string().min(8).max(2048),
});

export const accountIdParamSchema = z.object({
  id: z.string().min(1),
});

export const versionParamSchema = z.object({
  version: z.string().min(1),
});

export const listVersionsQuerySchema = z.object({
  type: z.enum(["release", "snapshot", "old_beta", "old_alpha", "all"]).default("all"),
  limit: z.coerce.number().int().min(1).max(2000).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createInstanceSchema = z.object({
  name: z.string().min(1).max(64),
  minecraftVersion: z.string().min(1).max(64),
  loader: z.enum(["vanilla", "fabric", "forge", "neoforge", "quilt", "liteloader"]).default("vanilla"),
  loaderVersion: z.string().max(64).optional(),
  javaPath: z.string().max(512).nullable().optional(),
  memoryMinMb: z.number().int().min(128).max(65536).optional(),
  memoryMaxMb: z.number().int().min(256).max(65536).optional(),
  jvmArgs: z.array(z.string().max(1024)).max(256).optional(),
  gameArgs: z.record(z.string(), z.string().max(1024)).optional(),
  width: z.number().int().min(320).max(16384).nullable().optional(),
  height: z.number().int().min(240).max(16384).nullable().optional(),
  fullscreen: z.boolean().optional(),
  serverIp: z.string().max(255).nullable().optional(),
  autoBackup: z.boolean().optional(),
  tags: z.array(z.string().min(1).max(32)).max(32).optional(),
  favorite: z.boolean().optional(),
  iconPath: z.string().max(2048).nullable().optional(),
  notes: z.string().max(10000).nullable().optional(),
  customGameDir: z.string().max(1024).nullable().optional(),
  preferredAccountId: z.string().max(64).nullable().optional(),
});

// Zod 4 applies defaults inside .partial(); strip it so a PATCH never resets the loader.
export const patchInstanceSchema = createInstanceSchema
  .extend({ loader: createInstanceSchema.shape.loader.unwrap() })
  .partial();

export const idParamSchema = z.object({
  id: z.string().min(1),
});

export const repairSchema = z.object({
  deepAssets: z.boolean().optional(),
});

export const backupSchema = z.object({
  kind: z.enum(["manual", "prelaunch", "postlaunch", "auto", "beforeDelete"]).optional(),
  label: z.string().min(1).max(64).optional(),
});

export const duplicateSchema = z.object({
  name: z.string().min(1).max(64).optional(),
});

export const installLoaderSchema = z.object({
  minecraftVersion: z.string().min(1).max(64),
  loaderVersion: z.string().min(1).max(64),
});

export const launchRequestSchema = z.object({
  instanceId: z.string().min(1),
  accountId: z.string().min(1),
  dryRun: z.boolean().optional(),
  quickPlay: z
    .object({
      world: z.string().max(128).optional(),
      server: z.string().max(255).optional(),
    })
    .optional(),
});

export const listSessionsQuerySchema = z.object({
  live: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const sessionIdParamSchema = z.object({
  sessionId: z.string().min(1),
});

export const taskIdParamSchema = z.object({
  taskId: z.string().min(1),
});

export const updateSettingsSchema = z.object({
  downloadConcurrency: z.number().int().min(1).max(64).optional(),
  defaultMemoryMaxMb: z.number().int().min(256).max(65536).optional(),
  memoryAuto: z.boolean().optional(),
  preferredJavaPath: z.string().max(512).nullable().optional(),
  extraJvmArgs: z.array(z.string().max(1024)).max(128).optional(),
  mirrorMode: z.enum(["auto", "official", "bmclapi", "custom"]).optional(),
  customMirrorBase: z.string().max(512).nullable().optional(),
  microsoftClientId: z.string().max(80).nullable().optional(),
  downloadSpeedLimitKBps: z.number().int().min(0).max(102400).optional(),
  httpProxy: z.string().max(512).nullable().optional(),
});

export const importSourceSchema = z.object({
  source: z.string().min(1).max(2048),
  name: z.string().min(1).max(64).optional(),
});

export const listLogsQuerySchema = z.object({
  level: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(1000),
  afterId: z.coerce.number().int().min(0).optional(),
});
