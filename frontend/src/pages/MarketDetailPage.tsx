import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { createVirtualizer } from "@tanstack/solid-virtual";
import { A, useNavigate } from "@solidjs/router";
import { usePageActive, usePageParams, usePageSearchParams } from "../layout/KeepAlivePages";
import { useAfterPaint } from "../hooks/useAfterPaint";
import type { MarketContentType, MarketProviderId, MarketVersion } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { useInstances, useMarketApplyUpdates, useMarketInstall, useMarketInstallModpack, useMarketInstalled, useMarketItem, useMarketUpdates, useMarketVersions, useMarketWorlds } from "../hooks/queries";
import { supportsInstance } from "../lib/marketCompatibility";
import { fmtBytes, fmtDateTime, loaderLabel } from "../lib/format";
import { marketStore } from "../stores/marketStore";
import { workspaceStore } from "../stores/workspaceStore";
import { copyText } from "../lib/toolkit";
import { toast } from "../stores/toastStore";
import { typeLabel } from "../components/MarketItemCard";
import { settledData } from "../components/downloadListLayout";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Skeleton,
  Tip,
  type BadgeTone,
} from "../fabrickit";

const TYPE_TONES: Record<string, BadgeTone> = {
  mod: "neutral",
  modpack: "accent",
  resourcepack: "outline",
  shader: "outline",
  datapack: "neutral",
  world: "accent",
};

const compact = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });

function openExternal(url: string): void {
  if (window.launcher?.openExternal) void window.launcher.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

function VersionRow(props: {
  version: MarketVersion;
  onInstall: (version: MarketVersion) => void;
  installing: boolean;
  installed: boolean;
  updating: boolean;
  disabled: boolean;
  incompatible: boolean;
  modpack?: boolean;
  modpackInstalling?: boolean;
  onInstallModpack?: (version: MarketVersion) => void;
}) {
  const loaders = () => props.version.loaders ?? (props.version.loader ? [props.version.loader] : []);
  const modpackOneClick = () => {
    const name = props.version.fileName.toLowerCase();
    return Boolean(props.version.fileUrl && (name.endsWith(".mrpack") || name.endsWith(".zip")));
  };
  return (
    <div class="version-row" data-installed={props.installed || undefined} data-disabled={(props.disabled && !props.modpack) || undefined}>
      <div class="version-row__main">
        <div class="version-row__title">
          <strong>{props.version.versionName}</strong>
          <Show when={props.installed}><Badge size="sm" tone="success"><AppIcon name="check_circle" size={10} />已安装</Badge></Show>
          <Show when={props.modpack}><Badge size="sm" tone="outline">创建新实例</Badge></Show>
          <Show when={props.disabled && !props.installed && !props.modpack}><Badge size="sm" tone="warning">{props.incompatible ? "不兼容所选实例" : "暂不支持"}</Badge></Show>
          <Show when={props.updating && !props.installed}><Badge size="sm" tone="outline">可更新</Badge></Show>
        </div>
        <div class="version-row__badges">
          <For each={props.version.minecraftVersions.slice(0, 4)}>{(mc) => <span class="version-chip">MC {mc}</span>}</For>
          <Show when={props.version.minecraftVersions.length > 4}>
            <span class="version-chip">+{props.version.minecraftVersions.length - 4}</span>
          </Show>
          <For each={loaders().slice(0, 3)}>{(loader) => <span class="version-chip">{loaderLabel(loader)}</span>}</For>
        </div>
        <span class="version-row__meta" title={props.version.fileName}>
          <span class="version-row__file">{props.version.fileName}</span>
          <Show when={props.version.releaseDate}><span class="home-hero__dot" />{fmtDateTime(props.version.releaseDate!)}</Show>
        </span>
      </div>
      <div class="version-row__side">
        <span class="version-row__size">{fmtBytes(props.version.fileSize)}</span>
        <Show
          when={props.modpack}
          fallback={
            <Button
              size="sm"
              variant={props.installed ? "ghost" : "soft"}
              disabled={props.installing || props.installed || props.disabled}
              loading={props.installing}
              title={props.disabled ? "此版本不支持所选实例" : undefined}
              icon={<AppIcon name={props.installed ? "check_circle" : "download"} size={14} />}
              onClick={() => props.onInstall(props.version)}
            >
              {props.installed ? "已安装" : props.installing ? "安装中…" : props.updating ? "更新" : "安装"}
            </Button>
          }
        >
          <div class="version-row__side-actions">
            <Button
              size="sm"
              variant="primary"
              disabled={!modpackOneClick() || props.modpackInstalling || props.disabled}
              loading={props.modpackInstalling}
              title={modpackOneClick() ? "下载整合包、创建独立实例并自动开始安装" : "该版本没有可安装的整合包文件"}
              icon={<AppIcon name="rocket" size={14} />}
              onClick={() => { if (modpackOneClick()) props.onInstallModpack?.(props.version); }}
            >
              {props.modpackInstalling ? "安装中…" : "一键安装"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!props.version.fileUrl}
              title="只下载整合包文件，之后可手动导入"
              icon={<AppIcon name="download" size={14} />}
              onClick={() => openExternal(props.version.fileUrl)}
            >
              文件
            </Button>
          </div>
        </Show>
      </div>
    </div>
  );
}

export function MarketDetailPage() {
  const params = usePageParams<{ id: string }>();
  const pageActive = usePageActive();
  const fetchReady = useAfterPaint(pageActive);
  const [searchParams] = usePageSearchParams<{ from?: string; provider?: string }>();
  const id = () => params.id;
  const navigate = useNavigate();
  const store = marketStore();
  const provider = (): MarketProviderId => {
    if (searchParams.provider === "curseforge") return "curseforge";
    if (searchParams.provider === "modrinth") return "modrinth";
    return store.provider;
  };
  const instancesQ = useInstances();
  // The list link carries `from=<type>`; pass it as a hint so Modrinth projects
  // that report data packs as generic mods are classified consistently.
  const fromType = (): MarketContentType | undefined => {
    const from = searchParams.from;
    return from === "mod" || from === "modpack" || from === "resourcepack" || from === "shader" || from === "datapack" || from === "world"
      ? from
      : undefined;
  };
  const itemQ = useMarketItem(id, provider, fromType, fetchReady);
  const versionsQ = useMarketVersions(id, provider, fetchReady);

  const installMutation = useMarketInstall();
  const modpackMutation = useMarketInstallModpack();
  const installedQ = useMarketInstalled(() => store.instanceId ?? undefined, fetchReady);
  const updatesQ = useMarketUpdates(() => store.instanceId ?? undefined, fetchReady);
  const applyUpdatesMutation = useMarketApplyUpdates();
  const adapterInstance = () => settledData(instancesQ)?.find((i) => i.id === store.instanceId);

  const [showAll, setShowAll] = createSignal(false);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [pending, setPending] = createSignal<MarketVersion | null>(null);
  const [modpackPendingId, setModpackPendingId] = createSignal<string | null>(null);
  const [pendingInstance, setPendingInstance] = createSignal<{ id: string; name: string } | null>(null);
  const [worldPickerOpen, setWorldPickerOpen] = createSignal(false);
  const worldsQ = useMarketWorlds(() => pendingInstance()?.id);
  const [iconFailed, setIconFailed] = createSignal(false);
  const favorite = workspaceStore((state) => state.marketFavorites.some((entry) => entry.id === id() && entry.provider === provider()));
  const returnView = (): string => {
    const from = typeof searchParams.from === "string" ? searchParams.from : "";
    return from === "favorites" || from === "mod" || from === "modpack" || from === "resourcepack" ||
      from === "shader" || from === "datapack" || from === "world"
      ? from
      : "all";
  };
  const detailLink = (): string => {
    const suffix = provider() !== "modrinth" ? `&provider=${provider()}` : "";
    return returnView() === "all" ? `/marketplace${provider() !== "modrinth" ? `?provider=${provider()}` : ""}` : `/marketplace?type=${returnView()}${suffix}`;
  };

  const item = () => settledData(itemQ);
  const versions = () => settledData(versionsQ);
  const installed = () => settledData(installedQ);

  // Derive the effective version/loader for filtering, mirroring the market bar.
  // A modpack creates its own instance, so the currently selected instance must
  // not filter it away.
  const isLoaderDriven = createMemo(() => item()?.type === "mod" || item()?.type === "modpack");
  const isModpack = createMemo(() => item()?.type === "modpack");
  const mcVersion = createMemo(() =>
    store.clearVersion
      ? store.version || undefined
      : store.version || (isModpack() ? undefined : adapterInstance()?.minecraftVersion || undefined),
  );
  const loader = createMemo(
    () =>
      (store.loader !== ""
        ? store.loader
        : !isModpack() && isLoaderDriven() && adapterInstance() && adapterInstance()!.loader !== "vanilla"
          ? adapterInstance()!.loader
          : "") || undefined,
  );

  const compatible = createMemo(() => {
    let list = versions() ?? [];
    if (!showAll()) {
      if (mcVersion()) list = list.filter((version) => version.minecraftVersions.includes(mcVersion()!));
      if (loader() && isLoaderDriven()) {
        list = list.filter((version) => (version.loaders ?? (version.loader ? [version.loader] : [])).includes(loader()!));
      }
      const instance = adapterInstance();
      if (instance && item()?.type === "mod") {
        list = list.filter((version) => supportsInstance(version, item()!.type, instance));
      }
    }
    return list;
  });
  const hidingSome = createMemo(() => !showAll() && (versions() ?? []).length !== compatible().length);
  const oneClickVersion = createMemo(() => compatible().find((version) => {
    const name = version.fileName.toLowerCase();
    return name.endsWith(".mrpack") || name.endsWith(".zip");
  }));
  const oneClickPending = () => modpackMutation.isPending && modpackPendingId() === oneClickVersion()?.id;

  const installedFiles = createMemo(
    () =>
      new Set(
        (installed() ?? [])
          .filter((entry) => entry.provider === provider() && entry.projectId === id())
          .map((entry) => entry.fileUrl),
      ),
  );
  // Installed-state matching is per-project (UX #2): browsing another version of
  // an installed project should offer "update to this version", not "install".
  const projectInstalled = createMemo(
    () => id() !== undefined && (installed() ?? []).some((entry) => entry.provider === provider() && entry.projectId === id()),
  );
  const projectUpdate = createMemo(
    () => (settledData(updatesQ) ?? []).find((entry) => entry.provider === provider() && entry.projectId === id()),
  );
  const compatibleCount = () => (versions() ?? []).length;
  const [versionScroll, setVersionScroll] = createSignal<HTMLDivElement>();
  const virtualizeVersions = () => compatible().length > 18;
  const versionVirtualizer = createVirtualizer({
    get count() {
      return compatible().length;
    },
    getScrollElement: () => {
      const el = versionScroll();
      return el?.isConnected ? el : null;
    },
    estimateSize: () => 80,
    overscan: 8,
  });
  createEffect(() => {
    const el = versionScroll();
    const count = compatible().length;
    if (!el?.isConnected || count === 0) return;
    versionVirtualizer.measure();
  });

  const runInstall = (version: MarketVersion, instanceId: string, instanceName: string, worldName?: string): void => {
    if (!id()) return;
    setPending(version);
    installMutation.mutate(
      { instanceId, provider: provider(), projectId: id(), versionId: version.id, ...(worldName ? { worldName } : {}) },
      {
        onSuccess: () => {
          toast.success(worldName ? `已安装到「${instanceName}」的世界「${worldName}」` : `已安装到「${instanceName}」`);
          setPending(null);
        },
        onError: (err) => {
          const message =
            err && typeof err === "object" && "code" in err
              ? friendlyError((err as { code: string; message: string }).code, (err as { message: string }).message)
              : err instanceof Error
                ? err.message
                : "安装失败";
          toast.error(message);
          setPending(null);
        },
      },
    );
  };

  const beginTarget = (version: MarketVersion, instance: { id: string; name: string }): void => {
    if (item()?.type === "datapack") {
      setPending(version);
      setPendingInstance(instance);
      setWorldPickerOpen(true);
      return;
    }
    runInstall(version, instance.id, instance.name);
  };

  const onInstallClick = (version: MarketVersion): void => {
    const instance = adapterInstance();
    if (!instance) {
      if (!settledData(instancesQ)?.length) {
        toast.warning("请先创建一个实例");
        return;
      }
      setPending(version);
      setPickerOpen(true);
      return;
    }
    beginTarget(version, instance);
  };

  const installModpackVersion = (version: MarketVersion | undefined): void => {
    if (!version || !id()) {
      toast.warning("没有可一键安装的整合包文件");
      return;
    }
    const archive = version.fileName.toLowerCase();
    if (!archive.endsWith(".mrpack") && !archive.endsWith(".zip")) {
      toast.warning("此版本没有可导入的 .mrpack 或 .zip 文件");
      return;
    }
    setModpackPendingId(version.id);
    modpackMutation.mutate(
      { provider: provider(), projectId: id(), versionId: version.id },
      {
        onSuccess: (result) => {
          toast.success(`已创建「${result.instance.name}」并开始安装`);
          navigate(`/instances/${result.instance.id}`);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "整合包安装失败"),
        onSettled: () => setModpackPendingId(null),
      },
    );
  };

  return (
    <div class="fabric-page page page--market-detail">
      <A class="detail-back" href={detailLink()}>
        <AppIcon name="arrow_back" size={14} />
        返回{returnView() === "all" ? "市场" : returnView() === "favorites" ? "收藏夹" : `${typeLabel(returnView())}${returnView() === "mod" ? " " : ""}分类`}
      </A>

      <Show when={Boolean(id()) && !item() && !itemQ.error}>
        <>
        <div class="fk-card market-detail-loading" aria-busy="true">
          <Skeleton width={60} height={60} radius={8} />
          <div><Skeleton width={120} height={14} /><Skeleton width="30%" height={20} /><Skeleton width="40%" height={11} /></div>
        </div>
        <div class="fk-card market-versions" aria-hidden="true">
          <div class="version-list">
            <For each={[0, 1, 2, 3]}>
              {() => <div class="version-row"><div class="version-row__main"><Skeleton width="26%" height={13} /><Skeleton width="42%" height={10} /></div><Skeleton width={64} height={24} radius={6} /></div>}
            </For>
          </div>
        </div>
        </>
      </Show>

      <Show when={itemQ.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void itemQ.refetch()} title="无法载入项目" />}
      </Show>

      <Show when={item()}>
        {(current) => (
          <>
            <header class="fk-card market-detail-hero">
              <div class="market-detail-hero__icon">
                <Show
                  when={current().iconUrl && !iconFailed()}
                  fallback={<span class="market-detail-hero__fallback">{[...current().name][0] ?? "M"}</span>}
                >
                  <img src={current().iconUrl!} alt="" onError={() => setIconFailed(true)} />
                </Show>
              </div>
              <div class="market-detail-hero__identity">
                <div class="market-detail-hero__eyebrow">
                  <Badge size="sm" tone={TYPE_TONES[current().type] ?? "neutral"}>{typeLabel(current().type)}</Badge>
                  <span class="market-source"><span class="market-source__dot" />{provider() === "curseforge" ? "CurseForge" : "Modrinth"}</span>
                  <Show when={projectUpdate()}>
                    {(entry) => (
                      <Badge size="sm" tone="warning" title={`${entry().currentVersionName} → ${entry().latestVersionName}`}>
                        可更新到 {entry().latestVersionName}
                      </Badge>
                    )}
                  </Show>
                </div>
                <h1>{current().name}</h1>
                <p>
                  <Show when={current().author} fallback="未知作者">{current().author}</Show>
                  <span class="home-hero__dot" />
                  {compact.format(current().downloads)} 次下载
                  <span class="home-hero__dot" />
                  {versions() || versionsQ.error ? `${compatibleCount()} 个版本` : "正在读取版本"}
                </p>
              </div>
              <div class="market-detail-hero__actions">
                <Show when={store.instanceId && (settledData(updatesQ) ?? []).length > 0}>
                  <Button
                    size="sm"
                    variant="soft"
                    icon={<AppIcon name="sync" size={14} />}
                    loading={applyUpdatesMutation.isPending}
                    disabled={applyUpdatesMutation.isPending}
                    title={`为当前实例更新 ${(settledData(updatesQ) ?? []).length} 个项目`}
                    onClick={() => {
                      const instanceId = store.instanceId;
                      if (!instanceId) return;
                      applyUpdatesMutation.mutate(instanceId, {
                        onSuccess: (result) => {
                          if (result.failed.length === 0) {
                            toast.success(`已更新 ${result.updated.length} 个项目`);
                          } else {
                            toast.error(`已更新 ${result.updated.length} 个，${result.failed.length} 个失败：${result.failed[0]!.name}`);
                          }
                        },
                        onError: (err) => toast.error(err instanceof Error ? err.message : "批量更新失败"),
                      });
                    }}
                  >
                    全部更新（{(settledData(updatesQ) ?? []).length}）
                  </Button>
                </Show>
                <Tip label={favorite() ? "取消收藏" : "收藏到工作室"}>
                  <IconButton
                    label={favorite() ? "取消收藏" : "收藏到工作室"}
                    onClick={() => {
                      const wasFavorite = favorite();
                      workspaceStore.getState().toggleMarketFavorite(current());
                      toast.success(wasFavorite ? "已取消收藏" : "已加入收藏");
                    }}
                  >
                    <AppIcon name="star" size={16} filled={favorite()} />
                  </IconButton>
                </Tip>
                <Tip label="复制项目链接">
                  <IconButton
                    label="复制项目链接"
                    onClick={() => {
                      const url = current().website ?? (provider() === "curseforge" ? `https://www.curseforge.com/minecraft/mc-mods/${encodeURIComponent(current().id)}` : `https://modrinth.com/project/${encodeURIComponent(current().id)}`);
                      void copyText(url).then((ok) => ok ? toast.success("项目链接已复制") : toast.error("复制失败"));
                    }}
                  >
                    <AppIcon name="link" size={16} />
                  </IconButton>
                </Tip>
                <Tip label="在浏览器中打开">
                  <IconButton
                    label="在浏览器中打开"
                    onClick={() => {
                      const url = current().website ?? (provider() === "curseforge" ? `https://www.curseforge.com/minecraft/mc-mods/${encodeURIComponent(current().id)}` : `https://modrinth.com/project/${encodeURIComponent(current().id)}`);
                      openExternal(url);
                    }}
                  >
                    <AppIcon name="open_in_new" size={16} />
                  </IconButton>
                </Tip>
                <Show
                  when={current().type === "modpack"}
                  fallback={
                    <Show
                      when={adapterInstance()}
                      fallback={
                        <Badge size="md" tone="outline"><AppIcon name="link" size={12} />安装时选择实例</Badge>
                      }
                    >
                      {(instance) => (
                        <div class="market-detail-instance">
                          <span>安装到</span>
                          <strong>{instance().name}</strong>
                          <small>MC {instance().minecraftVersion} · {loaderLabel(instance().loader)}</small>
                        </div>
                      )}
                    </Show>
                  }
                >
                  <div class="market-detail-hero__cta">
                    <Button
                      variant="primary"
                      disabled={!oneClickVersion() || modpackMutation.isPending}
                      loading={oneClickPending()}
                      title={oneClickVersion() ? "下载整合包、创建独立实例并自动开始安装" : "没有可一键安装的整合包文件"}
                      icon={<AppIcon name="rocket" size={15} />}
                      onClick={() => installModpackVersion(oneClickVersion())}
                    >
                      一键安装
                    </Button>
                    <Button variant="soft" icon={<AppIcon name="upload_file" size={15} />} onClick={() => navigate("/instances?import=1")}>
                      导入本地包
                    </Button>
                  </div>
                </Show>
              </div>
            </header>

            <Show when={current().description}>
              <section class="fk-card market-about">
                <header class="detail-card-head">
                  <span class="detail-card-head__icon"><AppIcon name="article" size={16} /></span>
                  <h2>关于此项目</h2>
                </header>
                <p>{current().description}</p>
              </section>
            </Show>

            <Show when={current().type === "modpack"}>
              <div class="market-import-panel">
                <span class="market-import-panel__icon"><AppIcon name="package_2" size={18} /></span>
                <div class="market-import-panel__text">
                  <strong>整合包会创建独立实例并自动安装</strong>
                  <p>
                    {oneClickVersion() || (!versions() && !versionsQ.error)
                      ? "一键安装会下载整合包、解析版本与加载器、写入覆盖文件并下载依赖，然后启动正常的游戏安装。也可以只下载文件后手动导入。"
                      : "这个版本没有可导入的整合包文件；可打开项目页查看安装说明。"}
                  </p>
                </div>
                <div class="market-import-panel__actions">
                  <Button size="sm" variant="primary" icon={<AppIcon name="rocket" size={14} />} disabled={!oneClickVersion() || modpackMutation.isPending} loading={oneClickPending()} title={oneClickVersion() ? "下载整合包并创建实例" : "没有可安装的整合包文件"} onClick={() => installModpackVersion(oneClickVersion())}>
                    一键安装
                  </Button>
                  <Button size="sm" variant="soft" icon={<AppIcon name="upload_file" size={14} />} onClick={() => navigate("/instances?import=1")}>
                    本地导入
                  </Button>
                  <Show when={current().website}>
                    <Button size="sm" variant="ghost" icon={<AppIcon name="open_in_new" size={14} />} onClick={() => openExternal(current().website!)}>
                      项目页
                    </Button>
                  </Show>
                </div>
              </div>
            </Show>

            <section class="fk-card market-versions" aria-label="可用版本">
              <header class="market-versions__head">
                <div>
                  <h2>可用版本</h2>
                  <p>
                    {!versions() && !versionsQ.error
                      ? "正在读取版本列表…"
                      : showAll()
                      ? `全部 ${versions()?.length ?? 0} 个${current().type === "modpack" ? "文件" : "版本"}`
                      : adapterInstance()
                        ? `${compatible().length} 个适配${current().type === "modpack" ? "文件" : "版本"}`
                        : `${compatible().length} 个${current().type === "modpack" ? "文件" : "版本"}`}
                    <Show when={!isModpack() && adapterInstance() && !showAll() && (mcVersion() || loader())}>
                      <span class="home-hero__dot" />
                      已按实例「{adapterInstance()!.name}」适配
                    </Show>
                  </p>
                </div>
                <Show when={hidingSome()}>
                  <Button size="sm" variant="ghost" icon={<AppIcon name="view_list" size={14} />} onClick={() => setShowAll(true)}>
                    查看全部 {versions()?.length ?? 0} 个
                  </Button>
                </Show>
                <Show when={showAll()}>
                  <Button size="sm" variant="ghost" icon={<AppIcon name="tune" size={14} />} onClick={() => setShowAll(false)}>
                    只看适配版本
                  </Button>
                </Show>
              </header>

              <Show when={Boolean(id()) && !settledData(versionsQ) && !versionsQ.error}>
                <div class="version-list" aria-busy="true">
                  <For each={[0, 1, 2]}>
                    {() => <div class="version-row"><div class="version-row__main"><Skeleton width="26%" height={13} /><Skeleton width="42%" height={10} /></div><Skeleton width={64} height={24} radius={6} /></div>}
                  </For>
                </div>
              </Show>

              <Show when={versionsQ.error}>
                {(error) => <ErrorState error={error()} onRetry={() => void versionsQ.refetch()} title="无法读取版本列表" />}
              </Show>

              <Show when={Boolean(settledData(versionsQ)) && !versionsQ.error && compatible().length === 0}>
                <EmptyState
                  compact
                  icon={<AppIcon name="inbox" size={24} />}
                  title={hidingSome() ? "没有适配该实例的版本" : "暂无可用版本"}
                  description={hidingSome() ? "可以查看全部版本，或更换适配实例。" : undefined}
                  action={<Show when={hidingSome()}><Button size="sm" variant="soft" onClick={() => setShowAll(true)}>查看全部版本</Button></Show>}
                />
              </Show>

              <Show
                when={virtualizeVersions()}
                fallback={
                  <div class="version-list">
                    <For each={compatible()}>
                      {(version) => {
                        const instance = adapterInstance();
                        const incompatible = Boolean(instance && item() && !supportsInstance(version, item()!.type, instance));
                        const modpack = item()?.type === "modpack";
                        const disabled = Boolean(item() && incompatible);
                        return (
                          <VersionRow
                            version={version}
                            installing={installMutation.isPending && pending()?.id === version.id}
                            installed={installedFiles().has(version.fileUrl)}
                            updating={projectInstalled() && !installedFiles().has(version.fileUrl)}
                            disabled={disabled || Boolean(modpack && modpackMutation.isPending)}
                            incompatible={incompatible}
                            modpack={modpack}
                            modpackInstalling={modpack && modpackMutation.isPending && modpackPendingId() === version.id}
                            onInstallModpack={installModpackVersion}
                            onInstall={onInstallClick}
                          />
                        );
                      }}
                    </For>
                  </div>
                }
              >
                <div class="version-list version-list--virtual" ref={setVersionScroll} data-ready={versionScroll() ? "" : undefined}>
                  <div class="version-list__spacer" style={{ height: `${versionVirtualizer.getTotalSize()}px` }}>
                    <For each={versionVirtualizer.getVirtualItems()}>
                      {(row) => {
                        const version = () => compatible()[row.index];
                        const instance = adapterInstance();
                        const current = version();
                        if (!current) return null;
                        const incompatible = Boolean(instance && item() && !supportsInstance(current, item()!.type, instance));
                        const modpack = item()?.type === "modpack";
                        const disabled = Boolean(item() && incompatible);
                        return (
                          <div
                            class="version-list__item"
                            data-index={row.index}
                            ref={(el) => versionVirtualizer.measureElement(el)}
                            style={{ transform: `translateY(${row.start}px)` }}
                          >
                            <VersionRow
                              version={current}
                              installing={installMutation.isPending && pending()?.id === current.id}
                              installed={installedFiles().has(current.fileUrl)}
                              updating={projectInstalled() && !installedFiles().has(current.fileUrl)}
                              disabled={disabled || Boolean(modpack && modpackMutation.isPending)}
                              incompatible={incompatible}
                              modpack={modpack}
                              modpackInstalling={modpack && modpackMutation.isPending && modpackPendingId() === current.id}
                              onInstallModpack={installModpackVersion}
                              onInstall={onInstallClick}
                            />
                          </div>
                        );
                      }}
                    </For>
                  </div>
                </div>
              </Show>
            </section>
          </>
        )}
      </Show>

      <Dialog
        open={pickerOpen()}
        onClose={() => setPickerOpen(false)}
        title="选择要安装到的实例"
        description={
          item()?.type === "datapack"
            ? "数据包会写入所选世界存档的 datapacks 目录，下一步选择世界"
            : item()?.type === "world"
              ? "存档会作为新的世界保存到所选实例（不覆盖已有存档）"
              : item()?.type === "mod" || item()?.type === "modpack"
                ? "只显示支持该版本的游戏版本与加载器"
                : "只显示支持该版本的游戏版本（资源包/光影不区分加载器）"
        }
        size="md"
        actions={<Button variant="ghost" onClick={() => setPickerOpen(false)}>取消</Button>}
      >
        <div class="instance-picker">
          <For each={settledData(instancesQ) ?? []}>
            {(instance) => {
              const supported = () => Boolean(pending() && item() && supportsInstance(pending()!, item()!.type, instance));
              return (
                <button
                  type="button"
                  class="instance-picker__row"
                  disabled={!supported() || installMutation.isPending}
                  onClick={() => {
                    const version = pending();
                    if (!version) return;
                    setPickerOpen(false);
                    store.setInstance(instance.id);
                    beginTarget(version, instance);
                  }}
                >
                  <span class="instance-picker__icon"><AppIcon name="widgets" size={16} /></span>
                  <span class="instance-picker__text">
                    <strong>{instance.name}</strong>
                    <small>MC {instance.minecraftVersion} · {loaderLabel(instance.loader)}{!supported() ? " · 不兼容此版本" : ""}</small>
                  </span>
                  <Show when={supported()}><AppIcon name="chevron_right" size={15} /></Show>
                </button>
              );
            }}
          </For>
        </div>
      </Dialog>

      <Dialog
        open={worldPickerOpen()}
        onClose={() => setWorldPickerOpen(false)}
        title="选择要安装数据包的世界"
        description="只会写入所选世界的 datapacks 目录，不会影响其他存档。"
        size="md"
        actions={<Button variant="ghost" onClick={() => setWorldPickerOpen(false)}>取消</Button>}
      >
        <Show when={worldsQ.isLoading}>
          <div class="instance-picker" aria-busy="true">
            <div class="instance-picker__row"><Skeleton width="55%" height={14} /><Skeleton width="30%" height={10} /></div>
          </div>
        </Show>
        <Show when={worldsQ.error}>
          {(error) => <ErrorState error={error()} onRetry={() => void worldsQ.refetch()} title="无法读取世界列表" />}
        </Show>
        <Show when={!worldsQ.isLoading && !worldsQ.error && (settledData(worldsQ)?.length ?? 0) === 0}>
          <EmptyState
            compact
            icon={<AppIcon name="public" size={24} />}
            title="这个实例还没有世界"
            description="先启动游戏创建一个世界，再回来安装数据包。"
          />
        </Show>
        <div class="instance-picker">
          <For each={settledData(worldsQ) ?? []}>
            {(world) => (
              <button
                type="button"
                class="instance-picker__row"
                disabled={installMutation.isPending}
                onClick={() => {
                  const version = pending();
                  const instance = pendingInstance();
                  if (!version || !instance) return;
                  setWorldPickerOpen(false);
                  runInstall(version, instance.id, instance.name, world.name);
                }}
              >
                <span class="instance-picker__icon"><AppIcon name="public" size={16} /></span>
                <span class="instance-picker__text">
                  <strong>{world.name}</strong>
                  <small>{fmtBytes(world.sizeBytes)} · {fmtDateTime(world.lastModified)} · {world.datapackCount ?? 0} 个数据包</small>
                </span>
                <AppIcon name="chevron_right" size={15} />
              </button>
            )}
          </For>
        </div>
      </Dialog>
    </div>
  );
}

function friendlyError(code: string, message: string): string {
  if (message.includes("Already installed")) return "该文件已安装到此实例";
  if (code === "CHECKSUM_MISMATCH") return `校验失败：${message}`;
  if (code === "DOWNLOAD_FAILED") return `下载失败：${message}`;
  return message || "安装失败";
}
