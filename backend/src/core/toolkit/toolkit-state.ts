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

export function loadToolkitState(dataDir: string): ToolkitState {
  const file = toolkitStatePath(dataDir);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ToolkitState>;
    return { ...defaultToolkitState(), ...raw, prefs: { ...defaultToolkitState().prefs, ...(raw.prefs ?? {}) } };
  } catch {
    return defaultToolkitState();
  }
}

export function saveToolkitState(dataDir: string, state: ToolkitState): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(toolkitStatePath(dataDir), JSON.stringify(state, null, 2), "utf8");
}
