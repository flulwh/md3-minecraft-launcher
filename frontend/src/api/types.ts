export type LoaderId = "vanilla" | "fabric" | "forge" | "neoforge" | "quilt" | "liteloader";

/** Result of GET /api/v1/app/update-check. */
export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number | null;
  checkedAt: string;
}

/** Aggregated playtime statistics from GET /api/v1/launch/playtime. */
export interface PlaytimeStats {
  totalSeconds: number;
  instances: Array<{ instanceId: string; totalSeconds: number; sessions: number }>;
}

/** Result of GET /api/v1/instances/:id/memory-recommendation. */
export interface MemoryRecommendation {
  recommendedMb: number;
  minMb: number;
  maxMb: number;
  totalMemMb: number;
  reason: string;
}

/** Result of GET /api/v1/system/memory. */
export interface SystemMemorySnapshot {
  totalMemMb: number;
  freeMemMb: number;
  usedMemMb: number;
  heapCapMb: number;
  sliderMaxMb: number;
  recommendedMb: number;
  reason: string;
}

/** Result of GET /api/v1/servers/status — MC server SLS ping. */
export interface ServerStatus {
  host: string;
  port: number;
  online: boolean;
  latencyMs: number | null;
  motd: string | null;
  favicon: string | null;
  playersOnline: number | null;
  playersMax: number | null;
  versionName: string | null;
  protocolVersion: number | null;
  error?: string | null;
}

/** Directory-scoped instance content that can be listed/toggled/deleted. */
export type ContentKind = "mod" | "resourcepack" | "shaderpack";

export interface ContentEntry {
  fileName: string;
  size: number;
  mtimeMs: number;
  enabled: boolean;
}

export interface ContentDirResult {
  dir: string;
}

export interface ApiEnvelope<T> {
  success: true;
  data: T;
}

export interface ApiErrorEnvelope {
  success: false;
  error: { code: string; message: string; details?: Record<string, unknown> };
}

export interface InstanceDto {
  id: string;
  name: string;
  minecraftVersion: string;
  loader: string;
  loaderVersion: string | null;
  javaPath: string | null;
  memoryMinMb: number | null;
  memoryMaxMb: number;
  jvmArgs: string[];
  gameArgs: Record<string, string>;
  width: number | null;
  height: number | null;
  fullscreen: boolean;
  serverIp: string | null;
  /** Create a backup before every launch (HMCL-style pre-launch backup). */
  autoBackup: boolean;
  tags: string[];
  favorite: boolean;
  /** Absolute path or file URL of a user-chosen icon; null = generated cover. */
  iconPath: string | null;
  /** Free-form user notes shown on the instance detail page. */
  notes: string | null;
  /** Optional absolute path to a user-chosen game directory; null = launcher-managed default. */
  customGameDir: string | null;
  /** Launch account pinned to this instance; falls back to the global current account when null. */
  preferredAccountId: string | null;
  gameDir: string;
  status: string;
  installedAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface InstanceCreateInput {
  name: string;
  minecraftVersion: string;
  loader?: LoaderId;
  loaderVersion?: string;
  /** null clears the value (automatic Java selection). */
  javaPath?: string | null;
  memoryMinMb?: number;
  memoryMaxMb?: number;
  jvmArgs?: string[];
  gameArgs?: Record<string, string>;
  width?: number | null;
  height?: number | null;
  fullscreen?: boolean;
  serverIp?: string | null;
  autoBackup?: boolean;
  tags?: string[];
  favorite?: boolean;
  iconPath?: string | null;
  notes?: string | null;
  customGameDir?: string | null;
  preferredAccountId?: string | null;
}

export type InstancePatchInput = Partial<InstanceCreateInput>;

// ---- instance backup / export / import / duplicate (v2.0) ----

export type InstanceBackupKind =
  | "manual"
  | "prelaunch"
  | "postlaunch"
  | "auto"
  | "beforeDelete";

export interface InstanceBackup {
  id: string;
  instanceId: string;
  kind: string;
  label: string | null;
  fileName: string;
  sizeBytes: number;
  fileCount: number;
  createdAt: string;
}

export interface BackupCreateInput {
  kind?: InstanceBackupKind;
  label?: string;
}

export interface RestoreResult {
  restored: boolean;
  fileCount: number;
}

export interface ExportResult {
  fileName: string;
  sizeBytes: number;
  path: string;
}

export interface ImportResult {
  instance: InstanceDto;
  format: "md3" | "mrpack" | "curseforge" | "technic" | "ftb";
  fileCount: number;
  pendingInstall: boolean;
}

// ---- Phase 8 health / deletion summary ----

export type HealthStatus = "ok" | "warn" | "issue";

export interface HealthCategory {
  id: string;
  label: string;
  status: HealthStatus;
  message: string;
}

export interface CorruptFile {
  file: string;
  reason: "missing" | "empty" | "size" | "sha1";
}

export interface HealthReport {
  instanceId: string;
  overall: "healthy" | "issues" | "not_installed";
  categories: HealthCategory[];
  corruptFiles: CorruptFile[];
  mods: { total: number; disabled: number };
  saves: { count: number; sizeBytes: number };
  at: string;
}

export interface DiskBreakdown {
  name: string;
  sizeBytes: number;
  fileCount: number;
}

export interface DeleteSummary {
  instanceId: string;
  totalSizeBytes: number;
  saves: { count: number; sizeBytes: number };
  hasBackups: boolean;
  backupCount: number;
  breakdown: DiskBreakdown[];
}

export interface ProfileTexture {
  url: string;
  model?: string;
}

export interface MinecraftProfileInfo {
  id: string;
  name: string;
  /** LittleSkin head avatar (Yggdrasil accounts only). */
  avatarUrl?: string;
  skins?: ProfileTexture[];
  capes?: ProfileTexture[];
  isActive?: boolean;
}

export interface PublicAccount {
  id: string;
  type: string;
  username: string;
  authServer: string;
  profiles: MinecraftProfileInfo[];
  hasStoredCredentials: boolean;
}

export interface YggdrasilLoginInput {
  username: string;
  password: string;
  profileName?: string;
}

export interface JavaRuntime {
  path: string;
  majorVersion: number;
  architecture: string;
  versionString?: string;
  vendor?: string;
  source: "system" | "managed" | "explicit";
  available?: boolean;
}

export interface JavaScanResult {
  runtimes: JavaRuntime[];
  scannedAt: number;
  stats?: JavaScanStats;
}

export interface JavaScanSourceCounts {
  env: number;
  path: number;
  wellKnown: number;
  registry: number;
  managed: number;
  deep: number;
}

export interface JavaScanStats {
  candidates: number;
  unique: number;
  probed: number;
  cached: number;
  failed: number;
  durationMs: number;
  deep: boolean;
  sources: JavaScanSourceCounts;
  dirsScanned?: number;
  deepScanTimedOut?: boolean;
}

export interface JavaRecommendation {
  versionId: string;
  requiredMajorVersion: number;
  recommendedMajorVersion?: number;
  declaredByMetadata: boolean;
  compatible: JavaRuntime[];
}

export type DownloadStatus =
  | "pending"
  | "downloading"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export type DownloadKind =
  | "client"
  | "client-mappings"
  | "library"
  | "native"
  | "asset-index"
  | "asset"
  | "log-config"
  | "java-runtime"
  | "loader"
  | "other";

export interface DownloadTaskSnapshot {
  taskId: string;
  kind: DownloadKind;
  dest: string;
  status: DownloadStatus;
  receivedBytes: number;
  totalBytes: number | null;
  progressPct: number;
  speedBps: number;
  etaSec: number | null;
  error?: string;
}

export interface DownloadStats {
  queued: number;
  active: number;
  aggregateSpeedBps: number;
  completedTotal: number;
  failedTotal: number;
}

export interface DownloadsResponse {
  stats: DownloadStats;
  tasks: DownloadTaskSnapshot[];
}

export interface PreflightCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface PreflightResult {
  success: boolean;
  checks: PreflightCheck[];
}

export interface LaunchCommand {
  javaPath: string;
  args: string[];
  cwd: string;
}

export interface LaunchResult {
  sessionId: string | null;
  command: LaunchCommand;
  preflight: PreflightResult;
  pid?: number;
  compatibility?: {
    minecraftVersion: string;
    requiredJava: number;
    selectedJava: number;
    compatible: boolean;
    minJava: number;
    recommendedJava: number;
  };
  removedJvmArgs?: Array<{ argument: string; minJava: number; reason: string }>;
}

export interface LiveSession {
  sessionId: string;
  instanceId: string;
  pid: number | null;
  status: "starting" | "running" | "stopping" | "stopped" | "crashed";
  startedAtMs: number;
  endedAtMs: number | null;
  exitCode: number | null;
  crashReason?: string | null;
  diagnosis?: CrashDiagnosis | null;
  crashReportPath?: string | null;
}

// ---- Process-Supervisor crash diagnosis ------------------------------------

export type CrashSeverity = "fatal" | "warning" | "info";

export interface CrashExitCodeAnalysis {
  code: number | null;
  signal: string | null;
  described: string;
  severity: CrashSeverity;
}

export interface CrashFinding {
  category: string;
  severity: CrashSeverity;
  summary: string;
  detail: string;
  autoFixable: boolean;
  suggestedFix?: string;
}

export interface CrashDiagnosis {
  exitCode: CrashExitCodeAnalysis;
  findings: CrashFinding[];
  headline: CrashFinding;
  evidence: string[];
}

/** WebSocket payload for `minecraft.exit`. */
export interface MinecraftExitData {
  exitCode: number | null;
  signal?: string | null;
  sessionId: string;
}

/** WebSocket payload for `minecraft.crash`; a failed spawn carries no exit code. */
export interface MinecraftCrashData {
  reason: string;
  exitCode?: number | null;
  sessionId: string;
  diagnosis?: CrashDiagnosis;
  crashReportPath?: string;
}

export interface CrashIncidentResponse {
  status: string;
  exitCode: number | null;
  crashReason: string | null;
  diagnosis: CrashDiagnosis | null;
  crashReportPath: string | null;
  crashReport: string | null;
}

export interface HistorySession {
  id: string;
  instanceId: string;
  /** null once the account has been removed. */
  accountId: string | null;
  pid: number | null;
  status: string;
  startedAt: string;
  endedAt: string | null;
  exitCode: number | null;
  crashReason: string | null;
}

export interface SettingsPayload {
  downloadConcurrency?: number;
  defaultMemoryMaxMb?: number;
  memoryAuto?: boolean;
  preferredJavaPath?: string | null;
  extraJvmArgs?: string[];
  mirrorMode?: "auto" | "official" | "bmclapi" | "custom";
  customMirrorBase?: string | null;
  microsoftClientId?: string | null;
  downloadSpeedLimitKBps?: number;
  httpProxy?: string | null;
}

export interface InstanceReadiness {
  instanceId: string;
  minecraftVersion: string;
  requiredJava: number;
  ready: boolean;
  items: Array<{ id: string; ok: boolean; label: string; action: string }>;
}

export interface MicrosoftDeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
  message: string;
}

export interface ManifestVersion {
  id: string;
  type: string;
  releaseTime?: string;
  url?: string;
}

export interface VersionsListResponse {
  latest: { release: string; snapshot: string };
  total: number;
  versions: ManifestVersion[];
}

export interface LoaderMeta {
  id: Exclude<LoaderId, "vanilla">;
  displayName: string;
}

export interface LoaderVersion {
  id: string;
  stable: boolean;
}

export interface LoaderVersionsResponse {
  loader: string;
  minecraft: string;
  versions: LoaderVersion[];
}

export interface VersionSummary {
  id: string;
  type: string;
  mainClass: string;
  inheritanceChain: string[];
  libraryCount: number;
  hasAssetIndex: boolean;
  assets?: string;
  javaVersion?: { component: string; majorVersion: number };
  clientSize?: number;
}

export interface VersionDescribeResponse {
  resolved: VersionSummary;
  inheritsFrom: string | null;
}

export interface HealthResponse {
  status: string;
  uptimeSec: number;
  version: string;
  node: string;
  components: {
    database: string;
    websocketClients: number;
    downloads: DownloadStats;
  };
}

export interface EventEnvelope<T = unknown> {
  type: string;
  timestamp: number;
  instanceId?: string;
  data: T;
}

export interface ProvisioningFailedData {
  instanceId: string;
  error: string;
}

/** WebSocket payload for `content.changed`; worlds and data packs have no content folder. */
export interface ContentChangedData {
  kind: ContentKind | "datapack" | "world";
}

/** WebSocket payload for `download.state`. */
export interface DownloadStateData {
  taskId: string;
  status: "paused" | "cancelled";
}

export const Events = {
  DOWNLOAD_PROGRESS: "download.progress",
  DOWNLOAD_COMPLETED: "download.completed",
  DOWNLOAD_FAILED: "download.failed",
  DOWNLOAD_STATE: "download.state",
  REPAIR_PROGRESS: "repair.progress",
  MINECRAFT_STARTING: "minecraft.starting",
  MINECRAFT_STARTED: "minecraft.started",
  MINECRAFT_LOG: "minecraft.log",
  MINECRAFT_EXIT: "minecraft.exit",
  MINECRAFT_CRASH: "minecraft.crash",
  INSTANCE_UPDATED: "instance.updated",
  CONTENT_CHANGED: "content.changed",
  JAVA_SCAN_DONE: "java.scan.done",
  PROVISIONING_FAILED: "provisioning.failed",
  INSTALL: "install.progress",
  MEMORY_TRIM: "memory.trim",
} as const;

export interface MinecraftLogData {
  level: string;
  message: string;
}

/** Batched log payload published on the same `minecraft.log` event. */
export interface MinecraftLogBatchData {
  lines: MinecraftLogData[];
}

export interface DownloadProgressData {
  taskId: string;
  kind: string;
  progressPct: number;
  receivedBytes: number;
  totalBytes: number | null;
  speedBps: number;
  etaSec: number | null;
}

export interface RepairProgressData {
  instanceId: string;
  stage: string;
  current: number;
  total: number;
}

// ---- instance installation (V2.0 install engine) ----

export type InstallPhase =
  | "CREATED"
  | "ANALYZING"
  | "PLANNING"
  | "PREPARING"
  | "DOWNLOADING"
  | "INSTALLING"
  | "FINALIZING"
  | "READY"
  | "PAUSED"
  | "RETRYING"
  | "CANCELLING"
  | "CANCELLED"
  | "FAILED";

export type InstanceStatus =
  | "CREATED"
  | "INSTALLING"
  | "READY"
  | "BROKEN"
  | "UPDATING"
  | "UNINSTALLING"
  | "DELETED";

export interface InstallationSnapshot {
  instanceId: string;
  phase: InstallPhase;
  instanceStatus: InstanceStatus;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSec: number | null;
  tasksDone: number;
  tasksTotal: number;
  error?: string;
  message?: string;
  updatedAt: number;
}

export type InstallationTaskKind =
  | "VERSION_JSON"
  | "CLIENT"
  | "LIBRARY"
  | "NATIVE"
  | "ASSET_INDEX"
  | "ASSET"
  | "LOADER";

export interface InstallationTask {
  id: string;
  kind: InstallationTaskKind;
  name: string;
  path: string;
  size: number;
  sha1?: string | null;
  cached: boolean;
  priority: number;
}

export interface InstallationPlan {
  instanceId: string;
  minecraft: string;
  loader?: { type: string; version: string };
  versionId: string;
  files: number;
  pendingFiles: number;
  totalBytes: number;
  cachedBytes: number;
  downloadBytes: number;
  tasks: InstallationTask[];
}

// ---- market ----

export type MarketProviderId = "modrinth" | "curseforge";

export type MarketContentType = "mod" | "modpack" | "resourcepack" | "shader" | "datapack" | "world";
export type MarketShaderLoader = "iris" | "optifine";

export type MarketSortIndex = "relevance" | "downloads" | "updated";

export interface MarketItemSummary {
  id: string;
  provider: MarketProviderId;
  name: string;
  type: MarketContentType;
  slug: string | null;
  description: string | null;
  author: string | null;
  iconUrl: string | null;
  website: string | null;
  downloads: number;
  categories?: string[];
}

export interface MarketHome {
  featured: MarketItemSummary[];
  popular: MarketItemSummary[];
  updated: MarketItemSummary[];
}

export interface MarketSearchResult {
  items: MarketItemSummary[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface MarketWorld {
  name: string;
  sizeBytes: number;
  lastModified: string;
  datapackCount: number;
}

export interface ModpackInstallResult {
  instance: { id: string; name: string };
  format: "md3" | "mrpack" | "curseforge" | "technic" | "ftb";
  fileCount: number;
  pendingInstall: boolean;
  installStarted: boolean;
  provider: MarketProviderId | "technic" | "ftb";
  projectId: string;
  versionId: string;
}

export interface MarketVersionHash {
  algorithm: "sha1" | "sha512";
  value: string;
}

export interface MarketVersionDependency {
  dependencyId: string | null;
  name: string | null;
  versionId: string | null;
  type: "required" | "optional" | "incompatible" | "embedded";
}

export interface MarketVersion {
  id: string;
  provider: MarketProviderId;
  itemId: string;
  versionName: string;
  minecraftVersions: string[];
  loader: string | null;
  loaders: string[];
  fileUrl: string;
  fileName: string;
  fileSize: number;
  hash: MarketVersionHash | null;
  dependencies: MarketVersionDependency[];
  releaseDate: string | null;
}
