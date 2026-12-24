import { For, Show, createMemo, createSignal } from "solid-js";
import { A, useNavigate, useParams, useSearchParams } from "@solidjs/router";
import type { MarketVersion } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { useInstances, useMarketInstall, useMarketInstalled, useMarketItem, useMarketVersions } from "../hooks/queries";
import { supportsInstance } from "../lib/marketCompatibility";
import { fmtBytes, fmtDateTime, loaderLabel } from "../lib/format";
import { marketStore } from "../stores/marketStore";
import { workspaceStore } from "../stores/workspaceStore";
import { copyText } from "../lib/toolkit";
import { toast } from "../stores/toastStore";
import { typeLabel } from "../components/MarketItemCard";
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
}) {
  const loaders = () => props.version.loaders ?? (props.version.loader ? [props.version.loader] : []);
  return (
    <div class="version-row" data-installed={props.installed || undefined} data-disabled={(props.disabled && !props.modpack) || undefined}>
      <div class="version-row__main">
        <div class="version-row__title">
          <strong>{props.version.versionName}</strong>
          <Show when={props.installed}><Badge size="sm" tone="success"><AppIcon name="check_circle" size={10} />已安装</Badge></Show>
          <Show when={props.modpack}><Badge size="sm" tone="outline">下载后导入</Badge></Show>
          <Show when={props.disabled && !props.installed && !props.modpack}><Badge size="sm" tone="warning">{props.incompatible ? "不兼容所选实例" : "暂不支持"}</Badge></Show>
          <Show when={props.updating && !props.installed}><Badge size="sm" tone="outline">可更新</Badge></Show>
        </div>
        <div class="version-row__badges">
          <For each={props.version.minecraftVersions}>{(mc) => <span class="version-chip">MC {mc}</span>}</For>
          <For each={loaders()}>{(loader) => <span class="version-chip">{loaderLabel(loader)}</span>}</For>
        </div>
        <span class="version-row__meta" title={props.version.fileName}>
          {props.version.fileName}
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
          <Button
            size="sm"
            variant="soft"
            disabled={!props.version.fileUrl}
            title="在浏览器下载 .mrpack，然后在实例页导入"
            icon={<AppIcon name="download" size={14} />}
            onClick={() => openExternal(props.version.fileUrl)}
          >
            获取文件
          </Button>
        </Show>
      </div>
    </div>
  );
}

export function MarketDetailPage() {
  const params = useParams<{ id: string }>();
  const [searchParams] = useSearchParams<{ from?: string }>();
  const id = () => params.id;
  const navigate = useNavigate();
  const store = marketStore();
  const instancesQ = useInstances();
  const itemQ = useMarketItem(id);
  const versionsQ = useMarketVersions(id);

  const installMutation = useMarketInstall();
  const installedQ = useMarketInstalled(() => store.instanceId ?? undefined);
  const adapterInstance = () => instancesQ.data?.find((i) => i.id === store.instanceId);

  const [showAll, setShowAll] = createSignal(false);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [pending, setPending] = createSignal<MarketVersion | null>(null);
  const [iconFailed, setIconFailed] = createSignal(false);
  const favorite = workspaceStore((state) => state.marketFavorites.some((entry) => entry.id === id()));
  const returnView = (): string => {
    const from = typeof searchParams.from === "string" ? searchParams.from : "";
    return from === "favorites" || from === "mod" || from === "modpack" || from === "resourcepack" || from === "shader"
      ? from
      : "all";
  };

  const item = () => itemQ.data;
  const versions = () => versionsQ.data;
  const installed = () => installedQ.data;

  // Derive the effective version/loader for filtering, mirroring the market bar.
  const isLoaderDriven = createMemo(() => item()?.type === "mod" || item()?.type === "modpack");
  const mcVersion = createMemo(() =>
    store.clearVersion ? store.version || undefined : store.version || adapterInstance()?.minecraftVersion || undefined,
  );
  const loader = createMemo(
    () =>
      (store.loader !== ""
        ? store.loader
        : isLoaderDriven() && adapterInstance() && adapterInstance()!.loader !== "vanilla"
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
      if (instance && (item()?.type === "mod" || item()?.type === "modpack")) {
        list = list.filter((version) => supportsInstance(version, item()!.type, instance));
      }
    }
    return list;
  });
  const hidingSome = createMemo(() => !showAll() && (versions() ?? []).length !== compatible().length);

  const installedFiles = createMemo(
    () =>
      new Set(
        (installed() ?? [])
          .filter((entry) => entry.provider === "modrinth" && entry.projectId === id())
          .map((entry) => entry.fileUrl),
      ),
  );
  // Installed-state matching is per-project (UX #2): browsing another version of
  // an installed project should offer "update to this version", not "install".
  const projectInstalled = createMemo(
    () => id() !== undefined && (installed() ?? []).some((entry) => entry.provider === "modrinth" && entry.projectId === id()),
  );
  const compatibleCount = () => (versions() ?? []).length;

  const runInstall = (version: MarketVersion, instanceId: string, instanceName: string): void => {
    if (!id()) return;
    setPending(version);
    installMutation.mutate(
      { instanceId, provider: "modrinth", projectId: id(), versionId: version.id },
      {
        onSuccess: () => {
          toast.success(`已安装到「${instanceName}」`);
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

  const onInstallClick = (version: MarketVersion): void => {
    const instance = adapterInstance();
    if (!instance) {
      if (!instancesQ.data || instancesQ.data.length === 0) {
        toast.warning("请先创建一个实例");
        return;
      }
      setPending(version);
      setPickerOpen(true);
      return;
    }
    runInstall(version, instance.id, instance.name);
  };

  return (
    <div class="fabric-page page page--market-detail">
      <A class="detail-back" href={returnView() === "all" ? "/marketplace" : `/marketplace?type=${returnView()}`}>
        <AppIcon name="arrow_back" size={14} />
        返回{returnView() === "all" ? "市场" : returnView() === "favorites" ? "收藏夹" : `${typeLabel(returnView())}分类`}
      </A>

      <Show when={itemQ.isLoading}>
        <div class="fk-card market-detail-loading" aria-busy="true">
          <Skeleton width={80} height={80} radius={22} />
          <div><Skeleton width="30%" height={25} /><Skeleton width="52%" height={11} /><Skeleton width="40%" height={22} radius={999} /></div>
        </div>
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
                  <span class="market-source"><span class="market-source__dot" />Modrinth</span>
                </div>
                <h1>{current().name}</h1>
                <p>
                  <Show when={current().author} fallback="未知作者">{current().author}</Show>
                  <span class="home-hero__dot" />
                  {compact.format(current().downloads)} 次下载
                  <span class="home-hero__dot" />
                  {compatibleCount()} 个版本
                </p>
              </div>
              <div class="market-detail-hero__actions">
                <Tip label={favorite() ? "取消收藏" : "收藏到工作室"}>
                  <IconButton
                    label={favorite() ? "取消收藏" : "收藏到工作室"}
                    onClick={() => {
                      workspaceStore.getState().toggleMarketFavorite(current());
                      toast.success(favorite() ? "已加入收藏" : "已取消收藏");
                    }}
                  >
                    <AppIcon name="star" size={16} filled={favorite()} />
                  </IconButton>
                </Tip>
                <Tip label="复制项目链接">
                  <IconButton
                    label="复制项目链接"
                    onClick={() => {
                      const url = current().website ?? `https://modrinth.com/project/${encodeURIComponent(current().id)}`;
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
                      const url = current().website ?? `https://modrinth.com/project/${encodeURIComponent(current().id)}`;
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
                  <Button variant="primary" icon={<AppIcon name="upload_file" size={15} />} onClick={() => navigate("/instances?import=1")}>
                    导入本地整合包
                  </Button>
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
                  <strong>整合包作为独立实例导入</strong>
                  <p>市场不会把整合包直接装入已有实例。先从版本列表获取 .mrpack，再到实例页导入；仅含覆盖文件的包可完整导入，引用外部文件的包目前会提示不支持。</p>
                </div>
                <div class="market-import-panel__actions">
                  <Button size="sm" variant="primary" icon={<AppIcon name="upload_file" size={14} />} onClick={() => navigate("/instances?import=1")}>
                    去导入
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
                    {showAll()
                      ? `全部 ${versions()?.length ?? 0} 个${current().type === "modpack" ? "文件" : "版本"}`
                      : adapterInstance()
                        ? `${compatible().length} 个适配${current().type === "modpack" ? "文件" : "版本"}`
                        : `${compatible().length} 个${current().type === "modpack" ? "文件" : "版本"}`}
                    <Show when={adapterInstance() && !showAll() && (mcVersion() || loader())}>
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
                  <Button size="sm" variant="ghost" icon={<AppIcon name="filter_none" size={14} />} onClick={() => setShowAll(false)}>
                    只看适配版本
                  </Button>
                </Show>
              </header>

              <Show when={versionsQ.isLoading}>
                <div class="version-list" aria-busy="true">
                  <For each={[0, 1, 2]}>
                    {() => <div class="version-row"><div class="version-row__main"><Skeleton width="26%" height={13} /><Skeleton width="42%" height={10} /></div><Skeleton width={64} height={26} radius={8} /></div>}
                  </For>
                </div>
              </Show>

              <Show when={versionsQ.error}>
                {(error) => <ErrorState error={error()} onRetry={() => void versionsQ.refetch()} title="无法读取版本列表" />}
              </Show>

              <Show when={!versionsQ.isLoading && !versionsQ.error && compatible().length === 0}>
                <EmptyState
                  compact
                  icon={<AppIcon name="inbox" size={24} />}
                  title={hidingSome() ? "没有适配该实例的版本" : "暂无可用版本"}
                  description={hidingSome() ? "可以查看全部版本，或更换适配实例。" : undefined}
                  action={<Show when={hidingSome()}><Button size="sm" variant="soft" onClick={() => setShowAll(true)}>查看全部版本</Button></Show>}
                />
              </Show>

              <div class="version-list">
                <For each={compatible()}>
                  {(version) => {
                    const instance = adapterInstance();
                    const incompatible = Boolean(instance && item() && !supportsInstance(version, item()!.type, instance));
                    const modpack = item()?.type === "modpack";
                    const disabled = Boolean(item() && (modpack || incompatible));
                    return (
                      <VersionRow
                        version={version}
                        installing={installMutation.isPending && pending()?.id === version.id}
                        installed={installedFiles().has(version.fileUrl)}
                        updating={projectInstalled() && !installedFiles().has(version.fileUrl)}
                        disabled={disabled}
                        incompatible={incompatible}
                        modpack={modpack}
                        onInstall={onInstallClick}
                      />
                    );
                  }}
                </For>
              </div>
            </section>
          </>
        )}
      </Show>

      <Dialog
        open={pickerOpen()}
        onClose={() => setPickerOpen(false)}
        title="选择要安装到的实例"
        description={item()?.type === "mod" || item()?.type === "modpack" ? "只显示支持该版本的游戏版本与加载器" : "只显示支持该版本的游戏版本（资源包/光影不区分加载器）"}
        size="md"
        actions={<Button variant="ghost" onClick={() => setPickerOpen(false)}>取消</Button>}
      >
        <div class="instance-picker">
          <For each={instancesQ.data ?? []}>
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
                    runInstall(version, instance.id, instance.name);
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
    </div>
  );
}

function friendlyError(code: string, message: string): string {
  if (message.includes("Already installed")) return "该文件已安装到此实例";
  if (code === "CHECKSUM_MISMATCH") return `校验失败：${message}`;
  if (code === "DOWNLOAD_FAILED") return `下载失败：${message}`;
  return message || "安装失败";
}
