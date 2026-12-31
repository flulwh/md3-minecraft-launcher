import { For, Show, createSignal } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import type { InstanceDto } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { LoaderChip } from "../design-system/LoaderChip";
import { AccountChip } from "./AccountChip";
import { InstallStatusChip } from "./InstallStatusChip";
import { InstanceCover } from "./InstanceCover";
import {
  useDeleteInstance,
  useDeleteSummary,
  useDuplicateInstance,
  useExportInstance,
  useUpdateInstance,
} from "../hooks/queries";
import { previewLaunch, startLaunch, stopSession } from "../lib/actions";
import { fmtBytes, fmtRelative } from "../lib/format";
import { launchStore } from "../stores/launchStore";
import { logStore } from "../stores/logStore";
import { toast } from "../stores/toastStore";
import { describeDeleteError } from "../lib/deleteErrors";
import { Badge, Button, Confirm, Dialog, IconButton, Menu, MenuItem, MenuSeparator, TextInput } from "../fabrickit";

export interface InstanceCardProps {
  instance: InstanceDto;
  lastPlayedAt?: string | null;
  onEdit?: (instance: InstanceDto) => void;
  /** Intercepts the card link while the page is in bulk-selection mode. */
  onClick?: () => void;
}

export function InstanceCard(props: InstanceCardProps) {
  const navigate = useNavigate();
  const [menuAnchor, setMenuAnchor] = createSignal<HTMLElement | null>(null);
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [confirmDuplicate, setConfirmDuplicate] = createSignal(false);
  const [renameOpen, setRenameOpen] = createSignal(false);
  const [renameValue, setRenameValue] = createSignal("");
  const deleteInstance = useDeleteInstance();
  const duplicate = useDuplicateInstance();
  const exportInstance = useExportInstance();
  const updateInstance = useUpdateInstance(() => props.instance.id);
  const predelete = useDeleteSummary(() => (confirmDelete() ? props.instance.id : undefined));
  const phase = launchStore((s) => s.byInstance[props.instance.id]?.phase ?? "idle");
  const runningLike = () => ["running", "launching"].includes(phase());
  const detailHref = () => `/instances/${props.instance.id}`;

  const openGameDir = (): void => {
    void window.launcher?.revealItem(props.instance.gameDir);
  };
  const openFolder = (relative: string): void => {
    void window.launcher?.revealItem(`${props.instance.gameDir}/${relative}`);
  };

  const closeMenu = (): void => { setMenuAnchor(null); };

  return (
    <>
      <article class="fk-card instance-card" data-running={runningLike() || undefined}>
        <A
          class="instance-card__link"
          href={detailHref()}
          aria-label={`打开实例 ${props.instance.name}`}
          onClick={(event) => {
            if (!props.onClick) return;
            event.preventDefault();
            props.onClick();
          }}
        />
        <header class="instance-card__head">
          <InstanceCover name={props.instance.name} iconPath={props.instance.iconPath} size="lg" />
          <div class="instance-card__identity">
            <h3 class="instance-card__name" title={props.instance.name}>{props.instance.name}</h3>
            <p class="instance-card__sub">Minecraft {props.instance.minecraftVersion}</p>
          </div>
          <div class="instance-card__tools">
            <IconButton
              label={props.instance.favorite ? "取消收藏" : "收藏"}
              size="sm"
              class={props.instance.favorite ? "is-favorite" : undefined}
              onClick={(event) => {
                event.stopPropagation();
                updateInstance.mutate({ favorite: !props.instance.favorite });
              }}
            >
              <AppIcon name="star" size={17} filled={props.instance.favorite} />
            </IconButton>
            <IconButton
              label={`实例「${props.instance.name}」的更多操作`}
              size="sm"
              aria-haspopup="menu"
              onClick={(event) => {
                event.stopPropagation();
                setMenuAnchor(event.currentTarget);
              }}
            >
              <AppIcon name="more_vert" size={17} />
            </IconButton>
          </div>
        </header>

        <div class="instance-card__badges">
          <LoaderChip loader={props.instance.loader} version={props.instance.loaderVersion} />
          <AccountChip instanceId={props.instance.id} />
          <InstallStatusChip instanceId={props.instance.id} status={props.instance.status} />
          <Show when={runningLike() || phase() === "crashed"}>
            <Badge size="sm" tone={runningLike() ? "success" : "danger"} busy={phase() === "launching"}>
              <AppIcon name={runningLike() ? "sports_esports" : "error"} size={11} filled={runningLike()} />
              {phase() === "running" ? "运行中" : phase() === "launching" ? "启动中" : "上次异常退出"}
            </Badge>
          </Show>
        </div>

        <Show when={props.instance.tags.length > 0}>
          <div class="instance-card__tags">
            <For each={props.instance.tags}>
              {(tag) => (
                <Badge size="sm" tone="outline">
                  <AppIcon name="label" size={10} />
                  {tag}
                </Badge>
              )}
            </For>
          </div>
        </Show>

        <footer class="instance-card__foot">
          <div class="instance-card__facts">
            <span>{fmtBytes((props.instance.memoryMaxMb ?? 0) * 1024 * 1024)} 内存</span>
            <span class="home-hero__dot" />
            <span>{fmtRelative(props.lastPlayedAt)}</span>
          </div>
          <div class="instance-card__cta">
            <Show
              when={runningLike() || phase() === "stopping"}
              fallback={
                <Button
                  size="sm"
                  variant={phase() === "crashed" ? "soft" : "primary"}
                  onClick={() =>
                    phase() === "crashed" ? navigate(detailHref()) : void startLaunch(props.instance.id)
                  }
                >
                  <AppIcon name={phase() === "crashed" ? "build" : "play_arrow"} size={14} filled={phase() !== "crashed"} />
                  {phase() === "crashed" ? "查看诊断" : "启动"}
                </Button>
              }
            >
              <Button size="sm" variant="danger" onClick={() => void stopSession(props.instance.id)}>
                <AppIcon name="stop" size={13} filled />
                停止
              </Button>
            </Show>
          </div>
        </footer>
      </article>

      <Menu anchor={menuAnchor()} open={menuAnchor() !== null} onClose={closeMenu} label="实例操作">
        <Show when={!runningLike()}>
          <MenuItem icon={<AppIcon name="play_arrow" size={16} />} onClick={() => { closeMenu(); void startLaunch(props.instance.id); }}>
            启动游戏
          </MenuItem>
          <MenuItem icon={<AppIcon name="fact_check" size={16} />} onClick={() => { closeMenu(); void previewLaunch(props.instance.id); toast.info("预检已开始，结果将在实例详情中展示"); }}>
            预检运行环境
          </MenuItem>
          <MenuSeparator />
        </Show>
        <MenuItem
          icon={<AppIcon name="star" size={16} filled={props.instance.favorite} />}
          onClick={() => { closeMenu(); updateInstance.mutate({ favorite: !props.instance.favorite }); }}
        >
          {props.instance.favorite ? "取消收藏" : "收藏"}
        </MenuItem>
        <MenuItem icon={<AppIcon name="folder_open" size={16} />} onClick={() => { closeMenu(); openGameDir(); }}>
          打开游戏目录
        </MenuItem>
        <MenuItem icon={<AppIcon name="extension" size={16} />} onClick={() => { closeMenu(); openFolder("mods"); }}>
          打开 Mods 目录
        </MenuItem>
        <MenuItem icon={<AppIcon name="image" size={16} />} onClick={() => { closeMenu(); openFolder("screenshots"); }}>
          打开截图目录
        </MenuItem>
        <MenuItem icon={<AppIcon name="coffee" size={16} />} onClick={() => { closeMenu(); navigate(`${detailHref()}?tab=settings`); }}>
          切换 Java 运行时
        </MenuItem>
        <MenuItem
          disabled={runningLike()}
          icon={<AppIcon name="notebook" size={16} />}
          onClick={() => { closeMenu(); setRenameValue(props.instance.name); setRenameOpen(true); }}
        >
          重命名
        </MenuItem>
        <MenuItem
          icon={<AppIcon name="image" size={16} />}
          onClick={() => {
            closeMenu();
            void window.launcher?.pickImage().then((picked) => {
              if (!picked) return;
              updateInstance.mutate(
                { iconPath: picked },
                { onSuccess: () => toast.success("已更新实例图标"), onError: (err) => toast.error(err instanceof Error ? err.message : "图标更新失败") },
              );
            });
          }}
        >
          选择图标
        </MenuItem>
        <MenuItem
          disabled={runningLike()}
          icon={<AppIcon name="archive" size={16} />}
          onClick={() => {
            closeMenu();
            exportInstance.mutate({ id: props.instance.id }, {
              onSuccess: (r) => {
                toast.success(`已导出 ${r.fileName}`);
                void window.launcher?.revealItem(r.path);
              },
              onError: (err) => toast.error(err instanceof Error ? err.message : "导出失败"),
            });
          }}
        >
          导出为压缩包
        </MenuItem>
        <MenuItem
          disabled={runningLike()}
          icon={<AppIcon name="archive" size={16} />}
          onClick={() => {
            closeMenu();
            exportInstance.mutate({ id: props.instance.id, format: "mrpack" }, {
              onSuccess: (r) => {
                toast.success(`已导出 ${r.fileName}`);
                void window.launcher?.revealItem(r.path);
              },
              onError: (err) => toast.error(err instanceof Error ? err.message : "导出失败"),
            });
          }}
        >
          导出为 Modrinth 整合包
        </MenuItem>
        <MenuItem
          disabled={runningLike()}
          icon={<AppIcon name="backup" size={16} />}
          onClick={() => { closeMenu(); navigate(`${detailHref()}?tab=overview#backup`); }}
        >
          备份与还原
        </MenuItem>
        <MenuItem disabled={runningLike()} icon={<AppIcon name="copy_all" size={16} />} onClick={() => { closeMenu(); setConfirmDuplicate(true); }}>
          复制实例
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon={<AppIcon name="tune" size={16} />} onClick={() => { closeMenu(); props.onEdit?.(props.instance); navigate(`${detailHref()}?tab=settings`); }}>
          编辑设置
        </MenuItem>
        <MenuItem danger icon={<AppIcon name="delete" size={16} />} onClick={() => { closeMenu(); setConfirmDelete(true); }}>
          删除实例
        </MenuItem>
      </Menu>

      <Confirm
        open={confirmDelete()}
        onClose={() => setConfirmDelete(false)}
        title={`删除实例「${props.instance.name}」？`}
        danger
        confirmText="删除"
        loading={deleteInstance.isPending}
        message={
          <>
            <p class="confirm-lead">将永久删除本地游戏文件（含存档、配置、Mod 与资源包），此操作无法撤销。</p>
            <Show
              when={predelete.data}
              fallback={<p class="confirm-muted">正在统计文件大小…</p>}
            >
              {(data) => (
                <dl class="confirm-stats">
                  <div><dt>占用的文件大小</dt><dd>{fmtBytes(data().totalSizeBytes)}</dd></div>
                  <div><dt>包含的世界</dt><dd>{data().saves.count} 个</dd></div>
                  <div><dt>本地备份</dt><dd>{data().hasBackups ? `${data().backupCount} 份` : "无"}</dd></div>
                </dl>
              )}
            </Show>
            <Show when={predelete.data && predelete.data.saves.count > 0}>
              <p class="confirm-warn">
                {predelete.data?.hasBackups
                  ? "如需保留，可先到「备份与还原」手动备份存档。"
                  : "建议先到「备份与还原」创建一个备份再删除。"}
              </p>
            </Show>
          </>
        }
        onConfirm={() =>
          deleteInstance.mutate(props.instance.id, {
            onSuccess: () => {
              logStore.getState().remove(props.instance.id);
              setConfirmDelete(false);
              toast.success(`已删除实例「${props.instance.name}」`);
            },
            onError: (err) => toast.error(describeDeleteError(err)),
          })
        }
      />

      <Dialog
        open={renameOpen()}
        onClose={() => setRenameOpen(false)}
        title="重命名实例"
        size="sm"
        actions={
          <>
            <Button variant="ghost" onClick={() => setRenameOpen(false)}>取消</Button>
            <Button
              variant="primary"
              disabled={!renameValue().trim() || renameValue().trim() === props.instance.name}
              loading={updateInstance.isPending}
              onClick={() =>
                updateInstance.mutate(
                  { name: renameValue().trim() },
                  {
                    onSuccess: () => {
                      setRenameOpen(false);
                      toast.success("已重命名实例");
                    },
                    onError: (err) => toast.error(err instanceof Error ? err.message : "重命名失败"),
                  },
                )
              }
            >
              保存
            </Button>
          </>
        }
      >
        <TextInput
          fullWidth
          value={renameValue()}
          onInput={(event) => setRenameValue(event.currentTarget.value)}
          maxLength={64}
          aria-label="实例名称"
        />
      </Dialog>

      <Confirm
        open={confirmDuplicate()}
        onClose={() => setConfirmDuplicate(false)}
        title={`复制实例「${props.instance.name}」？`}
        confirmText="复制"
        loading={duplicate.isPending}
        message={
          <>
            将创建一份完整的副本（含存档、配置与 Mod），新实例名称为「{props.instance.name} - 副本」。
            <span class="confirm-muted">库文件会被复用，不会重复下载。</span>
          </>
        }
        onConfirm={() =>
          duplicate.mutate(
            { id: props.instance.id },
            {
              onSuccess: (dup) => {
                setConfirmDuplicate(false);
                toast.success(`已创建副本「${dup.name}」`);
              },
              onError: (err) => toast.error(err instanceof Error ? err.message : "复制失败"),
            },
          )
        }
      />
    </>
  );
}
