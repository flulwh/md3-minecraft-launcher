import { For, Show, createSignal } from "solid-js";
import type { InstanceBackup } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { useBackups, useCreateBackup, useDeleteBackup, useRestoreBackup } from "../hooks/queries";
import { fmtBytes, fmtDateTime } from "../lib/format";
import { toast } from "../stores/toastStore";
import { Badge, Button, Confirm, EmptyState, IconButton, Menu, MenuItem, Skeleton } from "../fabrickit";

const KIND_LABELS: Record<string, string> = {
  manual: "手动",
  prelaunch: "启动前",
  postlaunch: "关闭后",
  auto: "自动",
  beforeDelete: "删除前",
};

export function BackupPanel(props: { instanceId: string; scrollKey: string }) {
  const create = useCreateBackup(() => props.instanceId);
  const restore = useRestoreBackup(() => props.instanceId);
  const remove = useDeleteBackup(() => props.instanceId);
  return (
    <section class="fk-card backup-panel" id={props.scrollKey} aria-label="备份与还原">
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="backup" size={16} /></span>
        <h2>备份与还原</h2>
        <span class="detail-card-head__spacer" />
        <Button
          size="sm"
          variant="soft"
          icon={<AppIcon name="add" size={14} />}
          loading={create.isPending}
          disabled={create.isPending}
          onClick={() =>
            create.mutate(undefined, {
              onSuccess: (backup) => toast.success(`备份完成：${backup.label ?? backup.fileName}`),
              onError: (err) => toast.error(err instanceof Error ? err.message : "备份失败"),
            })
          }
        >
          {create.isPending ? "备份中…" : "创建备份"}
        </Button>
      </header>
      <p class="backup-panel__note">备份为自包含压缩包，包含存档、配置与 Mod；删除实例后备份仍会保留，可用于还原。</p>
      <BackupRows instanceId={props.instanceId} restore={restore} remove={remove} />
    </section>
  );
}

function BackupRows(props: {
  instanceId: string;
  restore: ReturnType<typeof useRestoreBackup>;
  remove: ReturnType<typeof useDeleteBackup>;
}) {
  const backups = useBackups(() => props.instanceId);
  const list = () => backups.data ?? [];
  const [anchor, setAnchor] = createSignal<{ el: HTMLElement; backup: InstanceBackup } | null>(null);
  const [restoreTarget, setRestoreTarget] = createSignal<InstanceBackup | null>(null);
  const [deleteTarget, setDeleteTarget] = createSignal<InstanceBackup | null>(null);

  return (
    <Show
      when={!backups.isPending}
      fallback={
        <div class="backup-list" aria-busy="true">
          <For each={[0, 1]}>
            {() => <div class="backup-row"><Skeleton width={26} height={26} radius={6} /><div class="backup-row__lines"><Skeleton width="30%" height={11} /><Skeleton width="62%" height={9} /></div></div>}
          </For>
        </div>
      }
    >
      <Show
        when={list().length > 0}
        fallback={
          <EmptyState
            compact
            icon={<AppIcon name="backup_table" size={24} />}
            title="还没有备份"
            description="点击「创建备份」保存当前存档、配置与 Mod。"
          />
        }
      >
        <div class="backup-list">
          <For each={list()}>
            {(backup) => (
              <div class="backup-row">
                <span class="backup-row__icon"><AppIcon name="archive" size={15} /></span>
                <div class="backup-row__body">
                  <div class="backup-row__title">
                    <strong>{backup.label ?? backup.fileName}</strong>
                    <Badge size="sm" tone={backup.kind === "manual" ? "neutral" : "outline"}>{KIND_LABELS[backup.kind] ?? backup.kind}</Badge>
                  </div>
                  <span>{fmtDateTime(backup.createdAt)} · {fmtBytes(backup.sizeBytes)} · {backup.fileCount} 个文件</span>
                </div>
                <IconButton
                  label={`备份「${backup.label ?? backup.fileName}」的操作`}
                  size="sm"
                  aria-haspopup="menu"
                  onClick={(event) => setAnchor({ el: event.currentTarget, backup })}
                >
                  <AppIcon name="more_vert" size={16} />
                </IconButton>
              </div>
            )}
          </For>
        </div>

        <Menu anchor={anchor()?.el ?? null} open={anchor() !== null} onClose={() => setAnchor(null)} label="备份操作">
          <MenuItem
            icon={<AppIcon name="restore" size={16} />}
            onSelect={() => {
              const current = anchor();
              if (current) setRestoreTarget(current.backup);
              setAnchor(null);
            }}
          >
            还原到此备份
          </MenuItem>
          <MenuItem
            danger
            icon={<AppIcon name="delete" size={16} />}
            onSelect={() => {
              const current = anchor();
              if (current) setDeleteTarget(current.backup);
              setAnchor(null);
            }}
          >
            删除备份
          </MenuItem>
        </Menu>

        <Confirm
          open={restoreTarget() !== null}
          onClose={() => setRestoreTarget(null)}
          title="从备份还原？"
          danger
          confirmText="还原"
          loading={props.restore.isPending}
          message={
            restoreTarget()
              ? `将用备份「${restoreTarget()!.label ?? restoreTarget()!.fileName}」覆盖当前游戏目录中的文件，现有更改可能丢失。建议先创建一个新备份。`
              : undefined
          }
          onConfirm={() => {
            const target = restoreTarget();
            if (!target) return;
            props.restore.mutate(target.id, {
              onSuccess: (result) => {
                setRestoreTarget(null);
                toast.success(`还原完成（${result.fileCount} 个文件）`);
              },
              onError: (err) => toast.error(err instanceof Error ? err.message : "还原失败"),
            });
          }}
        />

        <Confirm
          open={deleteTarget() !== null}
          onClose={() => setDeleteTarget(null)}
          title="删除此备份？"
          danger
          confirmText="删除"
          loading={props.remove.isPending}
          message={deleteTarget() ? `将删除备份「${deleteTarget()!.label ?? deleteTarget()!.fileName}」，此操作不可恢复。` : undefined}
          onConfirm={() => {
            const target = deleteTarget();
            if (!target) return;
            props.remove.mutate(target.id, {
              onSuccess: () => {
                setDeleteTarget(null);
                toast.success("备份已删除");
              },
              onError: (err) => toast.error(err instanceof Error ? err.message : "删除失败"),
            });
          }}
        />
      </Show>
    </Show>
  );
}
