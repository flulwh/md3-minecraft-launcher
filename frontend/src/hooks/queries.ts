import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/solid-query";
import { createEffect, createSignal, mergeProps, on } from "solid-js";
import { usePageActive } from "../layout/pageActivity";
import { accountsApi } from "../api/accountsApi";
import { contentApi } from "../api/contentApi";
import { instancesApi, type InstallControlResponse } from "../api/instancesApi";
import { ApiError } from "../api/http";
import { installStore } from "../stores/installStore";
import { repairStore } from "../stores/repairStore";
import { toast } from "../stores/toastStore";
import {
  marketApi,
  type MarketHomeParams,
  type MarketSearchParams,
} from "../api/marketApi";
import { downloadsApi, healthApi, launchApi, playtimeApi, settingsApi } from "../api/launcherApi";
import { newsApi } from "../api/newsApi";
import { searchChineseContent, type ChineseSearchParams } from "../lib/chineseMarket";
import { javaApi, loadersApi, systemApi, versionsApi, type VersionsFilter } from "../api/systemApi";
import type {
  ContentKind,
  InstanceCreateInput,
  InstancePatchInput,
  MarketContentType,
  MarketProviderId,
  SettingsPayload,
  YggdrasilLoginInput,
} from "../api/types";

export type MaybeAccessor<T> = T | (() => T);
function read<T>(value: MaybeAccessor<T>): T {
  return typeof value === "function" ? (value as () => T)() : value;
}

export const qk = {
  health: ["health"] as const,
  instances: ["instances"] as const,
  instance: (id: string) => ["instances", id] as const,
  accounts: ["accounts"] as const,
  java: ["java"] as const,
  versions: (filter: VersionsFilter) => ["versions", filter] as const,
  loaders: ["loaders"] as const,
  loaderVersions: (loader: string, mc: string) => ["loaderVersions", loader, mc] as const,
  downloads: ["downloads"] as const,
  liveSessions: ["sessions", "live"] as const,
  historySessions: ["sessions", "history"] as const,
  playtime: ["playtime"] as const,
  settings: ["settings"] as const,
  systemMemory: ["system", "memory"] as const,
  content: (id: string, kind: ContentKind) => ["instances", id, "content", kind] as const,
  contentDir: (id: string, kind: ContentKind) => ["instances", id, "content", kind, "dir"] as const,
  backups: (id: string) => ["instances", id, "backups"] as const,
  marketHome: ["market", "home"] as const,
  news: ["news"] as const,
  marketSearch: (params: MarketSearchParams) => ["market", "search", params] as const,
  marketItem: (id: string) => ["market", "item", id] as const,
  marketVersions: (id: string) => ["market", "item", id, "versions"] as const,
};

/** Pauses polling while the owning keep-alive page is hidden and catches up on return. */
function usePolledQuery<T extends { refetch: () => unknown }>(interval: number, create: (poll: () => number | false) => T): T {
  const active = usePageActive();
  const query = create(() => (active() ? interval : false));
  let hiddenAt = 0;
  createEffect(on(active, (visible) => {
    if (!visible) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= interval) void query.refetch();
  }, { defer: true }));
  return query;
}

export function useHealth() {
  return usePolledQuery(30_000, (poll) => useQuery(() => ({
    queryKey: qk.health,
    queryFn: () => healthApi.get(),
    refetchInterval: poll(),
    retry: 1,
  })));
}

export function useInstances() {
  return useQuery(() => ({ queryKey: qk.instances, queryFn: () => instancesApi.list() }));
}

export function useInstance(id: MaybeAccessor<string | undefined>) {
  const instanceId = () => read(id);
  return useQuery(() => ({
    queryKey: qk.instance(instanceId() ?? ""),
    queryFn: () => instancesApi.get(instanceId() as string),
    enabled: Boolean(instanceId()),
  }));
}

export function useCreateInstance() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (input: InstanceCreateInput) => instancesApi.create(input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.instances }),
  }));
}

export function useUpdateInstance(id: MaybeAccessor<string>) {
  const qc = useQueryClient();
  const instanceId = () => read(id);
  return useMutation(() => ({
    mutationFn: (patch: InstancePatchInput) => instancesApi.update(instanceId(), patch),
    onSuccess: (data) => {
      // Publish the saved row now so forms can resync in their own onSuccess.
      if (data && typeof data === "object" && data.id) qc.setQueryData(qk.instance(data.id), data);
      void qc.invalidateQueries({ queryKey: qk.instances });
      void qc.invalidateQueries({ queryKey: qk.instance(instanceId()) });
    },
  }));
}

export function useDeleteInstance() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (id: string) => instancesApi.remove(id),
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: qk.instances });
      qc.removeQueries({ queryKey: qk.instance(id) });
    },
  }));
}

export function useRepairInstance(id: MaybeAccessor<string>) {
  const qc = useQueryClient();
  const instanceId = () => read(id);
  return useMutation(() => ({
    mutationFn: () => instancesApi.repair(instanceId()),
    // Drop the previous run's last frame so a new repair starts from zero.
    onMutate: () => repairStore.getState().finish(instanceId()),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.instances }),
  }));
}

// ---- V2.0 install engine ----

export function useInstall() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (id: string) => instancesApi.install(id),
    onSuccess: (_data, id) => {
      void qc.invalidateQueries({ queryKey: qk.instances });
      void qc.invalidateQueries({ queryKey: qk.instance(id) });
    },
  }));
}

const INSTALL_CONTROL_LABEL: Record<"pause" | "resume" | "cancel", string> = {
  pause: "暂停",
  resume: "继续",
  cancel: "取消",
};

/**
 * Resyncs the live install store and instance queries after a rejected control
 * request. The session may have finished, or the backend may have restarted
 * and lost its in-memory session, so the UI must not keep showing a stale panel.
 */
async function refreshInstallSnapshot(qc: QueryClient, id: string): Promise<void> {
  try {
    const snap = await instancesApi.installSnapshot(id);
    if (snap && !["READY", "FAILED", "CANCELLED"].includes(snap.phase)) {
      installStore.getState().update(snap);
    } else {
      installStore.getState().clear(id);
    }
  } catch {
    // The instance may be gone or the backend may be restarting; drop the stale snapshot.
    installStore.getState().clear(id);
  }
  void qc.invalidateQueries({ queryKey: qk.instance(id) });
  void qc.invalidateQueries({ queryKey: qk.instances });
}

export function useInstallControl() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: ({ id, action }: { id: string; action: "pause" | "resume" | "cancel" }): Promise<InstallControlResponse> => {
      if (action === "pause") return instancesApi.installPause(id);
      if (action === "resume") return instancesApi.installResume(id);
      return instancesApi.installCancel(id);
    },
    onError: (err, vars) => {
      const label = INSTALL_CONTROL_LABEL[vars.action];
      const notFound =
        err instanceof ApiError &&
        (err.code === "NOT_FOUND" || err.code === "INSTANCE_NOT_FOUND" || err.httpStatus === 404);
      const conflict =
        err instanceof ApiError && (err.code === "CONFLICT" || err.httpStatus === 409);
      if (notFound) {
        toast.warning(`安装会话已结束，无法${label}，已刷新安装状态`);
      } else if (conflict) {
        toast.warning(`当前安装状态无法${label}：${err.message}`);
      } else {
        toast.error(err instanceof Error ? err.message : `${label}安装失败`);
      }
      void refreshInstallSnapshot(qc, vars.id);
    },
    onSettled: (_data, _error, vars) => {
      void qc.invalidateQueries({ queryKey: qk.instance(vars.id) });
      void qc.invalidateQueries({ queryKey: qk.instances });
    },
  }));
}

// ---- v2.0 backup / export / import / duplicate ----

export function useBackups(instanceId: MaybeAccessor<string | undefined>) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: qk.backups(id() ?? ""),
    queryFn: () => instancesApi.backups(id() as string),
    enabled: Boolean(id()),
  }));
}

export function useCreateBackup(instanceId: MaybeAccessor<string>) {
  const qc = useQueryClient();
  const id = () => read(instanceId);
  return useMutation(() => ({
    mutationFn: (input?: import("../api/types").BackupCreateInput) =>
      instancesApi.createBackup(id(), input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.backups(id()) }),
  }));
}

export function useRestoreBackup(instanceId: MaybeAccessor<string>) {
  const qc = useQueryClient();
  const id = () => read(instanceId);
  return useMutation(() => ({
    mutationFn: (backupId: string) => instancesApi.restoreBackup(id(), backupId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.instance(id()) }),
  }));
}

export function useDeleteBackup(instanceId: MaybeAccessor<string>) {
  const qc = useQueryClient();
  const id = () => read(instanceId);
  return useMutation(() => ({
    mutationFn: (backupId: string) => instancesApi.removeBackup(id(), backupId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.backups(id()) }),
  }));
}

export function useDuplicateInstance() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: ({ id, name }: { id: string; name?: string }) => instancesApi.duplicate(id, name),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.instances }),
  }));
}

export function useExportInstance() {
  return useMutation(() => ({
    mutationFn: (vars: { id: string; format?: "md3" | "mrpack" }) =>
      instancesApi.exportInstance(vars.id, vars.format ?? "md3"),
  }));
}

export function useImportInstance() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (file: File) => instancesApi.importInstance(file),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.instances }),
  }));
}

export function useImportInstanceSource() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (source: string) => instancesApi.importSource(source),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.instances }),
  }));
}

// ---- Phase 8 health / deletion summary ----

export function useInstanceReadiness(instanceId: MaybeAccessor<string | undefined>) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: [...qk.instance(id() ?? ""), "readiness"] as const,
    queryFn: () => instancesApi.readiness(id() as string),
    enabled: Boolean(id()),
    staleTime: 15_000,
  }));
}

export function useInstanceHealth(instanceId: MaybeAccessor<string | undefined>) {
  const [deep, setDeep] = createSignal(false);
  const id = () => read(instanceId);
  const q = useQuery(() => ({
    queryKey: [...qk.instance(id() ?? ""), "health", deep()] as const,
    queryFn: () => instancesApi.health(id() as string, deep()),
    enabled: Boolean(id()),
  }));
  return mergeProps(q, { get deep() { return deep(); }, setDeep });
}

export function useDeleteSummary(instanceId: MaybeAccessor<string | undefined>) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: [...qk.instance(id() ?? ""), "predelete"] as const,
    queryFn: () => instancesApi.predelete(id() as string),
    enabled: Boolean(id()),
  }));
}

export function useAccounts() {
  return useQuery(() => ({ queryKey: qk.accounts, queryFn: () => accountsApi.list() }));
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (id: string) => accountsApi.remove(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.accounts }),
  }));
}

export function useOfflineLogin() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (username: string) => accountsApi.createOffline(username),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.accounts }),
  }));
}

export function useYggdrasilLogin() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (input: YggdrasilLoginInput) => accountsApi.loginYggdrasil(input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.accounts }),
  }));
}

export function useRefreshAccount() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (id: string) => accountsApi.refresh(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.accounts }),
  }));
}

export function useJavaRuntimes() {
  return useQuery(() => ({ queryKey: qk.java, queryFn: () => javaApi.runtimes(), staleTime: 60_000 }));
}

export function useJavaScan() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (deep?: boolean) => javaApi.scan(deep === true ? { deep: true } : {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.java }),
  }));
}

export function useJavaAdd() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (path: string) => javaApi.add(path),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.java }),
  }));
}

export function useJavaRemove() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (path: string) => javaApi.remove(path),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.java }),
  }));
}

export function useJavaManaged() {
  return useQuery(() => ({ queryKey: [...qk.java, "managed"] as const, queryFn: () => javaApi.managed(), staleTime: 60_000 }));
}

export function useJavaDownload() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (major: number) => javaApi.download(major),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.java }),
  }));
}

export function useJavaRemoveManaged() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (major: number) => javaApi.removeManaged(major),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.java }),
  }));
}

export function useJavaEnsure() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (minecraftVersion: string) => javaApi.ensure(minecraftVersion),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.java }),
  }));
}

export function useVersions(filter: MaybeAccessor<VersionsFilter>) {
  const f = () => read(filter);
  return useQuery(() => ({
    queryKey: qk.versions(f()),
    queryFn: () => versionsApi.list(f()),
    staleTime: 10 * 60_000,
  }));
}

export function useLoaders() {
  return useQuery(() => ({ queryKey: qk.loaders, queryFn: () => loadersApi.list(), staleTime: Infinity }));
}

export function useLoaderVersions(loader: MaybeAccessor<string | undefined>, mc: MaybeAccessor<string | undefined>) {
  const l = () => read(loader);
  const m = () => read(mc);
  return useQuery(() => ({
    queryKey: qk.loaderVersions(l() ?? "", m() ?? ""),
    queryFn: () => loadersApi.versions(l() as string, m() as string),
    enabled: Boolean(l() && m() && l() !== "vanilla"),
  }));
}

export function useDownloads() {
  return useQuery(() => ({ queryKey: qk.downloads, queryFn: () => downloadsApi.list() }));
}

export function useDownloadControl() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (args: { taskId: string; action: "pause" | "resume" | "cancel" }) =>
      downloadsApi.control(args.taskId, args.action),
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.downloads }),
  }));
}

export function useLiveSessions() {
  return useQuery(() => ({ queryKey: qk.liveSessions, queryFn: () => launchApi.liveSessions() }));
}

export function useHistorySessions(limit = 50) {
  return useQuery(() => ({
    queryKey: [...qk.historySessions, limit],
    queryFn: () => launchApi.historySessions(limit),
  }));
}

export function usePlaytime() {
  return usePolledQuery(60_000, (poll) => useQuery(() => ({ queryKey: qk.playtime, queryFn: () => playtimeApi.get(), refetchInterval: poll() })));
}

export function useMemoryRecommendation(instanceId: MaybeAccessor<string | undefined>) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: ["instances", id() ?? "", "memory-recommendation"] as const,
    queryFn: () => instancesApi.memoryRecommendation(id() as string),
    enabled: Boolean(id()),
    staleTime: 5 * 60_000,
  }));
}

export function useSettings() {
  return useQuery(() => ({ queryKey: qk.settings, queryFn: () => settingsApi.get() }));
}

export function useSystemMemory() {
  return usePolledQuery(30_000, (poll) => useQuery(() => ({
    queryKey: qk.systemMemory,
    queryFn: () => systemApi.memory(),
    staleTime: 15_000,
    refetchInterval: poll(),
  })));
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (patch: SettingsPayload) => settingsApi.update(patch),
    onSuccess: (data) => qc.setQueryData(qk.settings, data),
  }));
}

// ---- instance content (mods / resourcepacks / shaderpacks) ----

export function useContent(instanceId: MaybeAccessor<string | undefined>, kind: MaybeAccessor<ContentKind>) {
  const id = () => read(instanceId);
  const k = () => read(kind);
  return useQuery(() => ({
    queryKey: qk.content(id() ?? "", k()),
    queryFn: () => contentApi.list(id() as string, k()),
    enabled: Boolean(id()),
  }));
}

export function useContentDir(instanceId: MaybeAccessor<string | undefined>, kind: MaybeAccessor<ContentKind>) {
  const id = () => read(instanceId);
  const k = () => read(kind);
  return useQuery(() => ({
    queryKey: qk.contentDir(id() ?? "", k()),
    queryFn: () => contentApi.dir(id() as string, k()),
    enabled: Boolean(id()),
    staleTime: Infinity,
  }));
}

export function useToggleContent(instanceId: MaybeAccessor<string>, kind: MaybeAccessor<ContentKind>) {
  const qc = useQueryClient();
  const id = () => read(instanceId);
  const k = () => read(kind);
  return useMutation(() => ({
    mutationFn: ({ fileName, enabled }: { fileName: string; enabled: boolean }) =>
      contentApi.toggle(id(), k(), fileName, enabled),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.content(id(), k()) });
      void qc.invalidateQueries({ queryKey: ["market", "installed", id()] });
    },
  }));
}

export function useRemoveContent(instanceId: MaybeAccessor<string>, kind: MaybeAccessor<ContentKind>) {
  const qc = useQueryClient();
  const id = () => read(instanceId);
  const k = () => read(kind);
  return useMutation(() => ({
    mutationFn: (fileName: string) => contentApi.remove(id(), k(), fileName),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.content(id(), k()) });
      void qc.invalidateQueries({ queryKey: ["market", "installed", id()] });
    },
  }));
}

export function useUploadContent(instanceId: MaybeAccessor<string>, kind: MaybeAccessor<ContentKind>) {
  const qc = useQueryClient();
  const id = () => read(instanceId);
  const k = () => read(kind);
  return useMutation(() => ({
    mutationFn: (file: File) => contentApi.import(id(), k(), file),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.content(id(), k()) }),
  }));
}

// ---- market ----

export function useNews() {
  return useQuery(() => ({
    queryKey: qk.news,
    queryFn: () => newsApi.feed(),
    staleTime: 10 * 60_000,
  }));
}

export function useMarketHome(
  filters?: MaybeAccessor<MarketHomeParams | undefined>,
  enabled: MaybeAccessor<boolean> = () => true,
) {
  const f = () => read(filters as MaybeAccessor<MarketHomeParams | undefined>);
  return useQuery(() => ({
    queryKey: ["market", "home", f() ?? {}],
    queryFn: () => marketApi.home(f()),
    enabled: read(enabled),
    staleTime: 5 * 60_000,
  }));
}

export function useMarketSearch(
  params: MaybeAccessor<MarketSearchParams>,
  enabled: MaybeAccessor<boolean> = () => true,
) {
  const p = () => read(params);
  return useQuery(() => ({
    queryKey: qk.marketSearch(p()),
    queryFn: () => marketApi.search(p()),
    // An empty query is valid when browsing a resource type: only the source
    // that actually carries that type is queried (worlds = CurseForge).
    enabled: read(enabled) && (p().q.trim().length > 0 || Boolean(p().type)),
    staleTime: 60_000,
  }));
}

export function useChineseMarket(params: () => ChineseSearchParams, enabled: () => boolean) {
  return useQuery(() => ({
    queryKey: ["market", "chinese", params()],
    queryFn: () => searchChineseContent(params(), (query) => marketApi.search(query)),
    enabled: enabled(),
    staleTime: 5 * 60_000,
  }));
}

export function useMarketItem(
  id: MaybeAccessor<string | undefined>,
  provider: MaybeAccessor<MarketProviderId> = () => "modrinth",
  type: MaybeAccessor<MarketContentType | undefined> = () => undefined,
  enabled: MaybeAccessor<boolean> = () => true,
) {
  const itemId = () => read(id);
  const source = () => read(provider);
  const expectedType = () => read(type);
  return useQuery(() => ({
    queryKey: [...qk.marketItem(itemId() ?? ""), source(), expectedType() ?? ""] as const,
    queryFn: () => marketApi.item(itemId() as string, source(), expectedType()),
    enabled: Boolean(itemId()) && read(enabled),
    staleTime: 30 * 60_000,
  }));
}

export function useMarketVersions(
  id: MaybeAccessor<string | undefined>,
  provider: MaybeAccessor<MarketProviderId> = () => "modrinth",
  enabled: MaybeAccessor<boolean> = () => true,
) {
  const itemId = () => read(id);
  const source = () => read(provider);
  return useQuery(() => ({
    queryKey: [...qk.marketVersions(itemId() ?? ""), source()] as const,
    queryFn: () => marketApi.versions(itemId() as string, source()),
    enabled: Boolean(itemId()) && read(enabled),
    staleTime: 60 * 60_000,
  }));
}

export function useMarketProviders(enabled: MaybeAccessor<boolean> = () => true) {
  return useQuery(() => ({
    queryKey: ["market", "providers"] as const,
    queryFn: () => marketApi.providers(),
    enabled: read(enabled),
    staleTime: 60 * 60_000,
  }));
}

export function useMarketWorlds(instanceId: MaybeAccessor<string | undefined>) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: ["market", "worlds", id() ?? ""] as const,
    queryFn: () => marketApi.worlds(id() as string),
    enabled: Boolean(id()),
    staleTime: 30_000,
  }));
}

export function useMarketInstalled(
  instanceId: MaybeAccessor<string | undefined>,
  enabled: MaybeAccessor<boolean> = () => true,
) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: ["market", "installed", id() ?? ""],
    queryFn: () => marketApi.installed(id() as string),
    enabled: Boolean(id()) && read(enabled),
  }));
}

export function useMarketUpdates(
  instanceId: MaybeAccessor<string | undefined>,
  enabled: MaybeAccessor<boolean> = () => true,
) {
  const id = () => read(instanceId);
  return useQuery(() => ({
    queryKey: ["market", "updates", id() ?? ""],
    queryFn: () => marketApi.updates(id() as string),
    enabled: Boolean(id()) && read(enabled),
    refetchOnMount: "always",
  }));
}

export function useMarketApplyUpdates() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (input: string | { instanceId: string; projectIds?: string[] }) => {
      const instanceId = typeof input === "string" ? input : input.instanceId;
      const projectIds = typeof input === "string" ? undefined : input.projectIds;
      return marketApi.applyUpdates(instanceId, projectIds);
    },
    onSettled: (_data, _err, input) => {
      const instanceId = typeof input === "string" ? input : input.instanceId;
      void qc.invalidateQueries({ queryKey: ["market", "updates", instanceId] });
      void qc.invalidateQueries({ queryKey: ["market", "installed", instanceId] });
      void qc.invalidateQueries({ queryKey: ["instances", instanceId, "content"] });
    },
  }));
}

export function useMarketInstall() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (input: { instanceId: string; provider: MarketProviderId; projectId: string; versionId: string; worldName?: string }) =>
      marketApi.install(input),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["market", "installed", vars.instanceId] });
      void qc.invalidateQueries({ queryKey: ["market", "worlds", vars.instanceId] });
      void qc.invalidateQueries({ queryKey: ["market", "updates", vars.instanceId] });
      void qc.invalidateQueries({ queryKey: ["instances", vars.instanceId, "content"] });
    },
  }));
}

export function useMarketInstallModpack() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (input: { provider: MarketProviderId; projectId: string; versionId: string; name?: string }) =>
      marketApi.installModpack(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["instances"] });
    },
  }));
}

export function useMarketUninstall() {
  const qc = useQueryClient();
  return useMutation(() => ({
    mutationFn: (input: { instanceId: string; provider: MarketProviderId; projectId: string }) =>
      marketApi.uninstall(input),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["market", "installed", vars.instanceId] });
      void qc.invalidateQueries({ queryKey: ["market", "worlds", vars.instanceId] });
    },
  }));
}
