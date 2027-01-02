import { For, Show, createMemo, createSignal } from "solid-js";
import { FadeShow } from "./InstanceCover";
import type { ContentKind } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { ContentUpdatePanel } from "./ContentUpdatePanel";
import {
  useContent,
  useContentDir,
  useMarketUpdates,
  useMarketWorlds,
  useRemoveContent,
  useToggleContent,
  useUploadContent,
} from "../hooks/queries";
import { updateForFile, updatesForKind } from "../lib/contentUpdates";
import { fmtBytes, fmtDateTime } from "../lib/format";
import { startLaunch } from "../lib/actions";
import { screenshotsApi, type ScreenshotEntry } from "../api/launcherApi";
import { marketApi } from "../api/marketApi";
import { toast } from "../stores/toastStore";
import { Badge, Button, Confirm, Dialog, EmptyState, ErrorState, IconButton, Skeleton, Switch, TextInput } from "../fabrickit";

interface ContentListPanelProps {
  instanceId: string;
  kind: ContentKind;
  icon: string;
  title: string;
  subtitle: string;
  emptyHint: string;
  /** Accepted extensions for local import, e.g. ".jar,.zip". */
  accept?: string;
}

const ACCEPT: Record<ContentKind, string> = {
  mod: ".jar,application/java-archive,application/x-java-archive",
  resourcepack: ".zip,application/zip",
  shaderpack: ".zip,application/zip",
};

const EXT: Record<ContentKind, string> = {
  mod: ".jar",
  resourcepack: ".zip",
  shaderpack: ".zip",
};

/** Reusable list + enable/disable + delete panel for directory-scoped instance content. */
export function ContentListPanel(props: ContentListPanelProps) {
  const list = useContent(() => props.instanceId, () => props.kind);
  const dir = useContentDir(() => props.instanceId, () => props.kind);
  const toggle = useToggleContent(() => props.instanceId, () => props.kind);
  const remove = useRemoveContent(() => props.instanceId, () => props.kind);
  const upload = useUploadContent(() => props.instanceId, () => props.kind);
  const updates = useMarketUpdates(() => props.instanceId);
  let fileInputRef: HTMLInputElement | undefined;
  const [pendingDelete, setPendingDelete] = createSignal<string | null>(null);
  const [dragOver, setDragOver] = createSignal(false);

  const accepted = () => props.accept ?? ACCEPT[props.kind];
  const expectedExt = () => EXT[props.kind];
  const entries = () => list.data ?? [];
  const enabledCount = () => entries().filter((entry) => entry.enabled).length;

  const tryImport = (file: File | undefined): void => {
    if (!file || upload.isPending) return;
    upload.mutate(file, {
      onSuccess: (result) => toast.success(`已导入 ${result.imported}`),
      onError: (err) => toast.error(err instanceof Error ? err.message : "导入失败"),
    });
  };

  return (
    <section
      class="fk-card content-panel"
      data-drag={dragOver() || undefined}
      onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target || !event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragOver(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        tryImport(event.dataTransfer?.files?.[0]);
      }}
      aria-label={props.title}
    >
      <FadeShow when={dragOver()}>
        <div class="content-panel__drop" aria-hidden="true">
          <AppIcon name="upload_file" size={26} />
          <strong>释放以导入 {expectedExt()}</strong>
        </div>
      </FadeShow>

      <input
        ref={fileInputRef}
        type="file"
        accept={accepted()}
        hidden
        onChange={(event) => {
          const input = event.currentTarget;
          tryImport(input.files?.[0]);
          input.value = "";
        }}
      />

      <header class="content-panel__head">
        <span class="detail-card-head__icon"><AppIcon name={props.icon} size={16} /></span>
        <div class="content-panel__title">
          <h2>{props.title}</h2>
          <p>{props.subtitle}</p>
          <Show when={props.kind !== "mod"}>
            <p class="content-panel__note">
              {props.kind === "shaderpack"
                ? "开关会同步到 Iris/OptiFine 的游戏内配置（需已安装对应模组），并在每次启动前自动重新应用。"
                : "开关会同步到游戏的 options.txt，并在每次启动前自动重新应用。"}
            </p>
          </Show>
        </div>
        <Badge size="sm" tone="outline">{entries().length} 项</Badge>
        <div class="content-panel__actions">
          <Button size="sm" variant="soft" icon={<AppIcon name="upload_file" size={14} />} loading={upload.isPending} disabled={upload.isPending} onClick={() => fileInputRef?.click()}>
            {upload.isPending ? "导入中…" : "导入"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<AppIcon name="folder_open" size={14} />}
            disabled={!dir.data}
            onClick={() => { if (dir.data) void window.launcher?.revealItem(dir.data.dir); }}
          >
            打开文件夹
          </Button>
        </div>
      </header>

      <Show when={list.isPending}>
        <div class="content-list" aria-busy="true">
          <For each={[0, 1, 2]}>
            {() => (
              <div class="content-row">
                <Skeleton width={26} height={26} radius={6} />
                <div class="content-row__lines"><Skeleton width="36%" height={10} /><Skeleton width="18%" height={8} /></div>
                <Skeleton width={34} height={20} radius={999} />
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={list.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void list.refetch()} title={`无法读取 ${props.title}`} />}
      </Show>

      <Show when={!list.isPending && !list.error && entries().length === 0}>
        <EmptyState
          compact
          icon={<AppIcon name={props.icon} size={24} />}
          title={props.emptyHint}
          description={`支持 ${expectedExt()} 文件，可直接拖入此面板或点击「导入」。`}
          action={<Button size="sm" variant="soft" icon={<AppIcon name="upload_file" size={14} />} onClick={() => fileInputRef?.click()}>导入文件</Button>}
        />
      </Show>

      <Show when={entries().length > 0}>
        <div class="content-panel__meta">
          <span>{enabledCount()} 个启用</span>
          <span class="home-hero__dot" />
          <span>{entries().length - enabledCount()} 个停用</span>
          <span class="content-panel__spacer" />
          <span>支持拖入 {expectedExt()} 文件</span>
        </div>
        <ul class="content-list">
          <For each={entries()}>
            {(entry) => {
              const displayName = () => entry.fileName.replace(/\.jar$|\.zip$|\.disabled$/gi, "");
              const update = () => updateForFile(updatesForKind(updates.isPending ? [] : updates.data ?? [], props.kind), entry.fileName);
              return (
                <li class="content-row" data-enabled={entry.enabled || undefined}>
                  <span class="content-row__icon">
                    <AppIcon name={entry.enabled ? "check_circle" : "block"} size={15} filled={entry.enabled} />
                  </span>
                  <div class="content-row__body">
                    <span class="content-row__name" title={entry.fileName}>{displayName() || entry.fileName}</span>
                    <span class="content-row__meta">
                      {entry.size > 0 ? fmtBytes(entry.size) : "文件夹"}
                      {entry.enabled ? "" : " · 已停用"}
                      {update() ? ` · 可更新到 ${update()!.latestVersionName}` : ""}
                    </span>
                  </div>
                  <Switch
                    class="content-row__switch"
                    checked={entry.enabled}
                    disabled={toggle.isPending}
                    onChange={() =>
                      toggle.mutate(
                        { fileName: entry.fileName, enabled: !entry.enabled },
                        { onError: (err) => toast.error(err instanceof Error ? err.message : "切换失败") },
                      )
                    }
                    ariaLabel={`${entry.enabled ? "停用" : "启用"} ${entry.fileName}`}
                  />
                  <IconButton label={`删除 ${entry.fileName}`} size="sm" tone="danger" onClick={() => setPendingDelete(entry.fileName)}>
                    <AppIcon name="delete" size={15} />
                  </IconButton>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>

      <ContentUpdatePanel instanceId={props.instanceId} kind={props.kind} />

      <Confirm
        open={pendingDelete() !== null}
        onClose={() => setPendingDelete(null)}
        title={pendingDelete() ? `删除「${pendingDelete()}」？` : "删除文件？"}
        danger
        confirmText="删除"
        loading={remove.isPending}
        message="将从实例的游戏目录中移除该文件，此操作不可恢复。"
        onConfirm={() => {
          const target = pendingDelete();
          if (!target) return;
          remove.mutate(target, {
            onSuccess: () => {
              setPendingDelete(null);
              toast.success(`已删除 ${target}`);
            },
            onError: (err) => toast.error(err instanceof Error ? err.message : "删除失败"),
          });
        }}
      />
    </section>
  );
}

/**
 * Saves are not a flat content folder: each world owns its own `datapacks/`
 * directory. This panel makes worlds visible (and openable) in the instance so
 * market-installed data packs have an observable destination.
 */
export function WorldsPanel(props: { instanceId: string; gameDir: string }) {
  const worlds = useMarketWorlds(() => props.instanceId);
  const entries = () => worlds.data ?? [];
  const [pendingDelete, setPendingDelete] = createSignal<string | null>(null);
  const [renameTarget, setRenameTarget] = createSignal<string | null>(null);
  const [renameText, setRenameText] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [exporting, setExporting] = createSignal<string | null>(null);
  const [importing, setImporting] = createSignal(false);
  let worldInputRef: HTMLInputElement | undefined;

  const invalidate = (): void => {
    void worlds.refetch();
  };
  const confirmDelete = async (): Promise<void> => {
    const target = pendingDelete();
    if (!target) return;
    setBusy(true);
    try {
      await marketApi.deleteWorld(props.instanceId, target);
      setPendingDelete(null);
      toast.success(`已删除世界「${target}」`);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除世界失败");
    } finally {
      setBusy(false);
    }
  };
  const confirmRename = async (): Promise<void> => {
    const target = renameTarget();
    const next = renameText().trim();
    if (!target) return;
    if (!next) return toast.error("请输入新的世界名称");
    setBusy(true);
    try {
      await marketApi.renameWorld(props.instanceId, target, next);
      setRenameTarget(null);
      setRenameText("");
      toast.success(`已重命名为「${next}」`);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "重命名失败");
    } finally {
      setBusy(false);
    }
  };

  const exportWorld = async (name: string): Promise<void> => {
    if (exporting() || busy()) return;
    setExporting(name);
    try {
      const result = await marketApi.exportWorld(props.instanceId, name);
      toast.success(`已导出「${result.fileName}」`);
      void window.launcher?.revealItem(result.path);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "导出世界失败");
    } finally {
      setExporting(null);
    }
  };

  const importWorld = async (file: File | undefined): Promise<void> => {
    if (!file || importing()) return;
    setImporting(true);
    try {
      const result = await marketApi.importWorld(props.instanceId, file);
      toast.success(`已导入世界「${result.name}」`);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "导入世界失败");
    } finally {
      setImporting(false);
    }
  };

  return (
    <section class="fk-card content-panel" aria-label="世界与数据包">
      <input
        ref={worldInputRef}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(event) => {
          const input = event.currentTarget;
          void importWorld(input.files?.[0]);
          input.value = "";
        }}
      />
      <header class="content-panel__head">
        <span class="detail-card-head__icon"><AppIcon name="public" size={16} /></span>
        <div class="content-panel__title">
          <h2>世界与数据包</h2>
          <p>存档位于实例的 saves 目录；数据包安装到所选世界的 datapacks 目录。</p>
          <p class="content-panel__note">从市场安装存档或数据包后，这里会同步显示。</p>
        </div>
        <Badge size="sm" tone="outline">{entries().length} 个世界</Badge>
        <div class="content-panel__actions">
          <Button
            size="sm"
            variant="soft"
            icon={<AppIcon name="upload_file" size={14} />}
            loading={importing()}
            disabled={importing()}
            onClick={() => worldInputRef?.click()}
          >
            {importing() ? "导入中…" : "导入世界"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<AppIcon name="folder_open" size={14} />}
            onClick={() => { void window.launcher?.revealItem(`${props.gameDir}/saves`); }}
          >
            打开存档目录
          </Button>
        </div>
      </header>

      <Show when={worlds.isPending}>
        <div class="content-list" aria-busy="true">
          <For each={[0, 1, 2]}>
            {() => (
              <div class="content-row">
                <Skeleton width={26} height={26} radius={6} />
                <div class="content-row__lines"><Skeleton width="42%" height={10} /><Skeleton width="24%" height={8} /></div>
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={worlds.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void worlds.refetch()} title="无法读取世界列表" />}
      </Show>

      <Show when={!worlds.isPending && !worlds.error && entries().length === 0}>
        <EmptyState
          compact
          icon={<AppIcon name="public" size={24} />}
          title="还没有世界存档"
          description="启动游戏创建一个世界，或从市场的「存档」分类安装一个。"
        />
      </Show>

      <Show when={entries().length > 0}>
        <ul class="content-list">
          <For each={entries()}>
            {(world) => (
              <li class="content-row" data-enabled>
                <span class="content-row__icon"><AppIcon name="public" size={15} /></span>
                <div class="content-row__body">
                  <span class="content-row__name" title={world.name}>{world.name}</span>
                  <span class="content-row__meta">
                    {fmtBytes(world.sizeBytes)} · {fmtDateTime(world.lastModified)} · {world.datapackCount ?? 0} 个数据包
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<AppIcon name="folder_open" size={14} />}
                  onClick={() => { void window.launcher?.revealItem(`${props.gameDir}/saves/${world.name}`); }}
                >
                  打开
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<AppIcon name="download" size={14} />}
                  loading={exporting() === world.name}
                  disabled={busy() || exporting() !== null}
                  onClick={() => { void exportWorld(world.name); }}
                >
                  导出
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<AppIcon name="play_arrow" size={14} />}
                  onClick={() => {
                    void startLaunch(props.instanceId, { world: world.name }).then((ok) => {
                      if (ok) toast.success(`正在启动并进入「${world.name}」`);
                    });
                  }}
                >
                  直接进入
                </Button>
                <IconButton
                  label={`重命名 ${world.name}`}
                  size="sm"
                  disabled={busy()}
                  onClick={() => { setRenameTarget(world.name); setRenameText(world.name); }}
                >
                  <AppIcon name="edit" size={15} />
                </IconButton>
                <IconButton
                  label={`删除 ${world.name}`}
                  size="sm"
                  tone="danger"
                  disabled={busy()}
                  onClick={() => setPendingDelete(world.name)}
                >
                  <AppIcon name="delete" size={15} />
                </IconButton>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Confirm
        open={pendingDelete() !== null}
        onClose={() => { if (!busy()) setPendingDelete(null); }}
        title={pendingDelete() ? `删除世界「${pendingDelete()}」？` : "删除世界？"}
        danger
        confirmText="删除"
        loading={busy()}
        message="将永久删除该世界的存档目录，此操作不可恢复。"
        onConfirm={() => { void confirmDelete(); }}
      />
      <Dialog
        open={renameTarget() !== null}
        onClose={() => { if (!busy()) setRenameTarget(null); }}
        icon={<AppIcon name="edit" size={19} />}
        title="重命名世界"
        description={`修改世界存档「${renameTarget() ?? ""}」的文件夹名称。`}
        busy={busy()}
        actions={
          <>
            <Button variant="ghost" disabled={busy()} onClick={() => setRenameTarget(null)}>取消</Button>
            <Button variant="primary" loading={busy()} onClick={() => { void confirmRename(); }}>重命名</Button>
          </>
        }
      >
        <TextInput
          label="新的世界名称"
          value={renameText()}
          fullWidth
          onInput={(event) => setRenameText(event.currentTarget.value)}
          onKeyDown={(event) => { if (event.key === "Enter") { void confirmRename(); } }}
        />
      </Dialog>
    </section>
  );
}

export function ScreenshotsPanel(props: { instanceId: string; gameDir: string }) {
  const [shots, setShots] = createSignal<ScreenshotEntry[] | null>(null);
  const [error, setError] = createSignal(false);
  const [pendingDelete, setPendingDelete] = createSignal<ScreenshotEntry | null>(null);
  const [deleting, setDeleting] = createSignal(false);
  const [renameTarget, setRenameTarget] = createSignal<ScreenshotEntry | null>(null);
  const [renameText, setRenameText] = createSignal("");
  const [renaming, setRenaming] = createSignal(false);
  const [refreshing, setRefreshing] = createSignal(false);
  const load = (): void => {
    setRefreshing(true);
    screenshotsApi
      .list(props.instanceId)
      .then((list) => { setShots(list); setError(false); })
      .catch(() => setError(true))
      .finally(() => setRefreshing(false));
  };
  const firstLoad = createMemo(() => shots() === null && !error());
  load();
  const entries = () => shots() ?? [];
  const removeShot = async (): Promise<void> => {
    const shot = pendingDelete();
    if (!shot) return;
    setDeleting(true);
    try {
      await screenshotsApi.remove(props.instanceId, shot.name);
      setPendingDelete(null);
      toast.success(`已删除 ${shot.name}`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除截图失败");
    } finally {
      setDeleting(false);
    }
  };
  const confirmRename = async (): Promise<void> => {
    const shot = renameTarget();
    const next = renameText().trim();
    if (!shot) return;
    if (!next) return toast.error("请输入新的截图名称");
    setRenaming(true);
    try {
      const renamed = await screenshotsApi.rename(props.instanceId, shot.name, next);
      setRenameTarget(null);
      setRenameText("");
      toast.success(`已重命名为 ${renamed.name}`);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "重命名截图失败");
    } finally {
      setRenaming(false);
    }
  };

  return (
    <section class="fk-card content-panel" aria-label="游戏截图">
      <header class="content-panel__head">
        <span class="detail-card-head__icon"><AppIcon name="image" size={16} /></span>
        <div class="content-panel__title">
          <h2>游戏截图</h2>
          <p>按 F2 保存的截图位于实例的 screenshots 目录。</p>
        </div>
        <Badge size="sm" tone="outline">{entries().length} 张</Badge>
        <div class="content-panel__actions">
          <Button
            size="sm"
            variant="ghost"
            icon={<AppIcon name="refresh" size={14} />}
            loading={refreshing() && !firstLoad()}
            disabled={refreshing()}
            onClick={load}
          >
            刷新
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={<AppIcon name="folder_open" size={14} />}
            onClick={() => { void window.launcher?.revealItem(`${props.gameDir}/screenshots`); }}
          >
            打开目录
          </Button>
        </div>
      </header>

      <Show when={error()}>
        <EmptyState
          compact
          icon={<AppIcon name="image" size={24} />}
          title="无法读取截图"
          description="请确认实例目录存在后重试。"
        />
      </Show>
      <Show when={firstLoad()}>
        <div class="shot-grid" aria-busy="true" aria-label="正在读取截图">
          <For each={[0, 1, 2, 3]}>{() => <Skeleton class="shot-grid__skeleton" width="100%" height="auto" radius={8} />}</For>
        </div>
      </Show>
      <Show when={!error() && !firstLoad() && entries().length === 0}>
        <EmptyState
          compact
          icon={<AppIcon name="image" size={24} />}
          title="还没有截图"
          description="游戏中按 F2 截图后会出现在这里。"
        />
      </Show>
      <Show when={!error() && entries().length > 0}>
        <div class="shot-grid" role="list">
          <For each={entries()}>
            {(shot) => (
              <div class="shot-grid__item" role="listitem">
                <a
                  class="shot-grid__link"
                  href={screenshotsApi.url(props.instanceId, shot.name)}
                  target="_blank"
                  rel="noreferrer"
                  title={`${shot.name} · ${fmtBytes(shot.sizeBytes)} · ${fmtDateTime(shot.lastModified)}`}
                >
                  <img
                    class="shot-grid__img"
                    src={screenshotsApi.url(props.instanceId, shot.name)}
                    alt={shot.name}
                    loading="lazy"
                    onError={(event) => event.currentTarget.setAttribute("data-broken", "")}
                  />
                </a>
                <div class="shot-grid__actions">
                  <IconButton
                    size="sm"
                    label={`重命名截图 ${shot.name}`}
                    onClick={() => { setRenameTarget(shot); setRenameText(shot.name.replace(/\.png$/i, "")); }}
                  >
                    <AppIcon name="edit" size={14} />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={`删除截图 ${shot.name}`}
                    onClick={() => setPendingDelete(shot)}
                  >
                    <AppIcon name="delete" size={14} />
                  </IconButton>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
      <Confirm
        open={pendingDelete() !== null}
        onClose={() => setPendingDelete(null)}
        title="删除这张截图？"
        danger
        confirmText="删除"
        loading={deleting()}
        message={pendingDelete() ? `将删除 ${pendingDelete()!.name}，此操作无法撤销。` : ""}
        onConfirm={() => void removeShot()}
      />
      <Dialog
        open={renameTarget() !== null}
        onClose={() => setRenameTarget(null)}
        title="重命名截图"
        description={`修改「${renameTarget()?.name ?? ""}」的文件名。`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>取消</Button>
            <Button variant="primary" loading={renaming()} disabled={renaming()} onClick={() => void confirmRename()}>保存</Button>
          </>
        }
      >
        <TextInput
          fullWidth
          value={renameText()}
          onInput={(event) => setRenameText(event.currentTarget.value)}
          onKeyDown={(event) => { if (event.key === "Enter") void confirmRename(); }}
          aria-label="新的截图名称"
          placeholder="例如 日落"
        />
      </Dialog>
    </section>
  );
}
