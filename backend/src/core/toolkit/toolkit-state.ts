import fs from "node:fs";
import path from "node:path";

export interface ToolkitServer {
  id: string;
  name: string;
  address: string;
  group: string;
  note: string;
  favorite: boolean;
  lastError: string | null;
  lastLatencyMs: number | null;
}

export interface ToolkitGroup {
  id: string;
  name: string;
  instanceIds: string[];
}

export interface ToolkitState {
  prefs: Record<string, unknown>;
  servers: ToolkitServer[];
  groups: ToolkitGroup[];
  pinnedInstanceIds: string[];
  unavailableJava: string[];
  downloadPriority: Record<string, number>;
  speedLimitKBps: number;
  backupRetention: number;
  /** Automatic pruning stays off until the user explicitly sets a retention. */
  backupRetentionEnabled: boolean;
  /** Epoch ms the schedule was enabled; anchor before the first scheduled backup. */
  scheduledBackupSince: number;
  scheduledBackupHours: number;
  worldsOnlyBackup: boolean;
  httpProxy: string | null;
  exitAction: "keep" | "minimize" | "tray" | "close";
  allowMultiInstance: boolean;
  lastWorld: Record<string, string>;
  lastServer: Record<string, string>;
  newsCache: unknown;
  featureUsage: Record<string, number>;
  autoOpenCrash: boolean;
  confirmLaunch: boolean;
  skipAssetCheck: boolean;
  closeToTray: boolean;
  keepTrayOnBoot: boolean;
}

export function defaultToolkitState(): ToolkitState {
  return {
    prefs: {},
    servers: [],
    groups: [],
    pinnedInstanceIds: [],
    unavailableJava: [],
    downloadPriority: {},
    speedLimitKBps: 0,
    backupRetention: 8,
    backupRetentionEnabled: false,
    scheduledBackupSince: 0,
    scheduledBackupHours: 0,
    worldsOnlyBackup: false,
    httpProxy: null,
    exitAction: "keep",
    allowMultiInstance: true,
    lastWorld: {},
    lastServer: {},
    newsCache: null,
    featureUsage: {},
    autoOpenCrash: true,
    confirmLaunch: false,
    skipAssetCheck: false,
    closeToTray: false,
    keepTrayOnBoot: false,
  };
}

export function toolkitStatePath(dataDir: string): string {
  return path.join(dataDir, "toolkit-state.json");
}

/** Catalog id of the "设置备份保留份数" action, recorded in featureUsage when run. */
const RETENTION_FEATURE_ID = "N046";

/**
 * Releases before `backupRetentionEnabled` always persisted the default of 8,
 * which is also what the UI action sets. Only a non-default value or a recorded
 * run of that action proves the user chose it.
 */
function hasLegacyRetentionEvidence(raw: Partial<ToolkitState>): boolean {
  const count = raw.backupRetention;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 50) return false;
  const uses = raw.featureUsage?.[RETENTION_FEATURE_ID];
  return count !== defaultToolkitState().backupRetention || (typeof uses === "number" && uses > 0);
}

export function loadToolkitState(dataDir: string): ToolkitState {
  const file = toolkitStatePath(dataDir);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ToolkitState>;
    const defaults = defaultToolkitState();
    return {
      ...defaults, ...raw,
      backupRetentionEnabled: raw.backupRetentionEnabled === true || hasLegacyRetentionEvidence(raw),
      prefs: { ...defaults.prefs, ...(raw.prefs ?? {}) },
    };
  } catch {
    return defaultToolkitState();
  }
}

export function saveToolkitState(dataDir: string, state: ToolkitState): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = toolkitStatePath(dataDir);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, file);
}
