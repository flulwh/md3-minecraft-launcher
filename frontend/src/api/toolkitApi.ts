import { http } from "./http";

export interface ToolkitResult {
  action: string;
  ok: boolean;
  message: string;
  data?: unknown;
}

export interface ToolkitOverview {
  instanceCount: number;
  favoriteCount: number;
  playtimeSeconds: number;
  downloadSpeedBps: number;
  queuedDownloads: number;
  activeDownloads: number;
  diskBytes: number;
  diskFiles: number;
  health: { healthy: number; issues: number; notInstalled: number };
  liveSessions: number;
  speedLimitKBps: number;
}

export const toolkitApi = {
  overview: (): Promise<ToolkitOverview> => http.get("/api/v1/toolkit/overview"),
  state: (): Promise<Record<string, unknown>> => http.get("/api/v1/toolkit/state"),
  run: (action: string, params?: Record<string, unknown>): Promise<ToolkitResult> =>
    http.post("/api/v1/toolkit/run", { action, params }),
};
