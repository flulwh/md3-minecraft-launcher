import { API_BASE, http } from "./http";
import type {
  CrashIncidentResponse,
  DownloadsResponse,
  HistorySession,
  LaunchResult,
  LiveSession,
  SettingsPayload,
  UpdateCheckResult,
  PlaytimeStats,
  ServerStatus,
} from "./types";

export interface LaunchOptionsInput {
  instanceId: string;
  accountId: string;
  dryRun?: boolean;
  quickPlay?: {
    world?: string | undefined;
    server?: string | undefined;
  } | undefined;
}

export const downloadsApi = {
  list: (): Promise<DownloadsResponse> => http.get("/api/v1/downloads"),
  control: (
    taskId: string,
    action: "pause" | "resume" | "cancel",
  ): Promise<{ taskId: string; action: string }> =>
    http.post(`/api/v1/downloads/${taskId}/${action}`),
};

export const launchApi = {
  launch: (opts: LaunchOptionsInput): Promise<LaunchResult> =>
    http.post("/api/v1/launch", opts),
  preview: (instanceId: string, accountId: string): Promise<LaunchResult> =>
    http.post("/api/v1/launch/preview", { instanceId, accountId }),
  liveSessions: (): Promise<{ live: true; sessions: LiveSession[] }> =>
    http.get("/api/v1/launch/sessions?live=1"),
  historySessions: (limit = 20): Promise<{ live: false; sessions: HistorySession[] }> =>
    http.get(`/api/v1/launch/sessions?limit=${limit}`),
  /** `stopped: false` means there was no live process to stop. */
  stop: (sessionId: string): Promise<{ stopped: boolean }> =>
    http.post(`/api/v1/launch/sessions/${sessionId}/stop`),
  kill: (sessionId: string): Promise<{ killed: boolean }> =>
    http.post(`/api/v1/launch/sessions/${sessionId}/kill`),
  incident: (sessionId: string): Promise<CrashIncidentResponse> =>
    http.get(`/api/v1/launch/sessions/${sessionId}/incident`),
};

export interface ScreenshotEntry {
  name: string;
  sizeBytes: number;
  lastModified: string;
}

export const screenshotsApi = {
  list: (instanceId: string): Promise<ScreenshotEntry[]> =>
    http.get(`/api/v1/instances/${encodeURIComponent(instanceId)}/screenshots`),
  url: (instanceId: string, name: string): string =>
    `${API_BASE}/api/v1/instances/${encodeURIComponent(instanceId)}/screenshots/${encodeURIComponent(name)}`,
  remove: (instanceId: string, name: string): Promise<{ deleted: string }> =>
    http.del(`/api/v1/instances/${encodeURIComponent(instanceId)}/screenshots/${encodeURIComponent(name)}`),
  rename: (instanceId: string, name: string, nextName: string): Promise<ScreenshotEntry> =>
    http.patch(`/api/v1/instances/${encodeURIComponent(instanceId)}/screenshots/${encodeURIComponent(name)}`, { name: nextName }),
};

export const gameLogsApi = {
  list: (instanceId: string): Promise<ScreenshotEntry[]> =>
    http.get(`/api/v1/instances/${encodeURIComponent(instanceId)}/gamelogs`),
  latestText: (instanceId: string): Promise<string> =>
    http.rawText(`/api/v1/instances/${encodeURIComponent(instanceId)}/gamelogs/latest.log`),
  share: (instanceId: string): Promise<{ id: string; url: string }> =>
    http.post(`/api/v1/instances/${encodeURIComponent(instanceId)}/gamelogs/share`),
};

export interface GameOptionEntry { key: string; value: string }
export interface GameOptionsPayload { exists: boolean; entries: GameOptionEntry[] }

export const gameOptionsApi = {
  get: (instanceId: string): Promise<GameOptionsPayload> =>
    http.get(`/api/v1/instances/${encodeURIComponent(instanceId)}/options`),
  save: (instanceId: string, entries: GameOptionEntry[]): Promise<{ count: number }> =>
    http.put(`/api/v1/instances/${encodeURIComponent(instanceId)}/options`, { entries }),
};

export const playtimeApi = {
  get: (): Promise<PlaytimeStats> => http.get("/api/v1/launch/playtime"),
};

export interface TerracottaStatus {
  version: string;
  phase: string;
  ready: boolean;
  room: string | null;
  url: string | null;
  difficulty: string | null;
  message: string | null;
  members: Array<{ id: string; name: string; kind: string }>;
}

export const terracottaApi = {
  status: (): Promise<TerracottaStatus> => http.get("/api/v1/terracotta/status"),
  prepare: (): Promise<TerracottaStatus> => http.post("/api/v1/terracotta/prepare"),
  host: (player: string): Promise<TerracottaStatus> => http.post("/api/v1/terracotta/host", { player }),
  join: (room: string, player: string): Promise<TerracottaStatus> => http.post("/api/v1/terracotta/join", { room, player }),
  idle: (): Promise<TerracottaStatus> => http.post("/api/v1/terracotta/idle"),
};

export const serverApi = {
  status: (host: string, port?: number): Promise<ServerStatus> => {
    const query = port === undefined
      ? `host=${encodeURIComponent(host)}`
      : `host=${encodeURIComponent(host)}&port=${port}`;
    return http.get(`/api/v1/servers/status?${query}`);
  },
};

export const settingsApi = {
  get: (): Promise<SettingsPayload> => http.get("/api/v1/settings"),
  update: (patch: SettingsPayload): Promise<SettingsPayload> =>
    http.put("/api/v1/settings", patch),
};

export const healthApi = {
  get: () => http.get<{ status: string; uptimeSec: number; version: string }>("/api/v1/health"),
};

export const appApi = {
  updateCheck: (force = false): Promise<UpdateCheckResult> =>
    http.get(`/api/v1/app/update-check${force ? "?force=1" : ""}`),
};
