import { http } from "./http";
import type {
  BackupCreateInput,
  DeleteSummary,
  ExportResult,
  HealthReport,
  ImportResult,
  InstanceBackup,
  InstanceCreateInput,
  InstanceDto,
  InstancePatchInput,
  InstallationPlan,
  InstallationSnapshot,
  InstallPhase,
  MemoryRecommendation,
  RestoreResult,
} from "./types";

/**
 * Response of the install control endpoints (pause/resume/cancel). The legacy
 * flag is kept for compatibility; `phase` reports the session phase when the
 * request was handled and `idempotent` marks a no-op repeat request. Failures
 * are surfaced as ApiError (404 NOT_FOUND when no live session exists, 409
 * CONFLICT when the current phase does not allow the action).
 */
export interface InstallControlResponse {
  applied: true;
  paused?: true;
  resumed?: true;
  cancelled?: true;
  phase?: InstallPhase;
  idempotent?: boolean;
}

export const instancesApi = {
  list: (): Promise<InstanceDto[]> => http.get("/api/v1/instances"),
  get: (id: string): Promise<InstanceDto> => http.get(`/api/v1/instances/${id}`),
  create: (input: InstanceCreateInput): Promise<InstanceDto> =>
    http.post("/api/v1/instances", input),
  update: (id: string, patch: InstancePatchInput): Promise<InstanceDto> =>
    http.patch(`/api/v1/instances/${id}`, patch),
  remove: (id: string): Promise<unknown> => http.del(`/api/v1/instances/${id}`),
  repair: (id: string, deepAssets?: boolean): Promise<{ redownloadedLibraries: number }> =>
    http.post(`/api/v1/instances/${id}/repair`, deepAssets ? { deepAssets } : {}),
  // ---- V2.0 install engine ----
  installPlan: (id: string): Promise<InstallationPlan> =>
    http.post(`/api/v1/instances/${id}/plan`),
  install: (id: string): Promise<{ started: true }> =>
    http.post(`/api/v1/instances/${id}/install`),
  installSnapshot: (id: string): Promise<InstallationSnapshot | null> =>
    http.get(`/api/v1/instances/${id}/install`),
  activeInstalls: (): Promise<InstallationSnapshot[]> =>
    http.get("/api/v1/installs/active"),
  installPause: (id: string): Promise<InstallControlResponse> =>
    http.post(`/api/v1/instances/${id}/install/pause`),
  installResume: (id: string): Promise<InstallControlResponse> =>
    http.post(`/api/v1/instances/${id}/install/resume`),
  installCancel: (id: string): Promise<InstallControlResponse> =>
    http.post(`/api/v1/instances/${id}/install/cancel`),
  // ---- v2.0 backup / export / import / duplicate ----
  backups: (id: string): Promise<InstanceBackup[]> =>
    http.get(`/api/v1/instances/${id}/backups`),
  createBackup: (id: string, input?: BackupCreateInput): Promise<InstanceBackup> =>
    http.post(`/api/v1/instances/${id}/backup`, input),
  restoreBackup: (id: string, backupId: string): Promise<RestoreResult> =>
    http.post(`/api/v1/instances/${id}/backups/${backupId}/restore`),
  removeBackup: (id: string, backupId: string): Promise<{ deleted: true }> =>
    http.del(`/api/v1/instances/${id}/backups/${backupId}`),
  exportInstance: (id: string, format: "md3" | "mrpack" = "md3"): Promise<ExportResult> =>
    http.post(`/api/v1/instances/${id}/export`, { format }),
  duplicate: (id: string, name?: string): Promise<InstanceDto> =>
    http.post(`/api/v1/instances/${id}/duplicate`, name ? { name } : {}),
  importInstance: (file: File): Promise<ImportResult> => {
    const form = new FormData();
    form.append("file", file, file.name);
    return http.upload("/api/v1/instances/import", form);
  },
  importSource: (source: string, name?: string): Promise<ImportResult> =>
    http.post("/api/v1/instances/import-source", name ? { source, name } : { source }),
  // ---- Phase 8 health / deletion summary ----
  health: (id: string, deep?: boolean): Promise<HealthReport> =>
    http.get(`/api/v1/instances/${id}/health${deep ? "?deep=true" : ""}`),
  readiness: (id: string): Promise<import("./types").InstanceReadiness> =>
    http.get(`/api/v1/instances/${id}/readiness`),
  predelete: (id: string): Promise<DeleteSummary> =>
    http.get(`/api/v1/instances/${id}/predelete`),
  memoryRecommendation: (id: string): Promise<MemoryRecommendation> =>
    http.get(`/api/v1/instances/${id}/memory-recommendation`),
};
