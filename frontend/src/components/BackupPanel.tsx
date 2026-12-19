import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { IconButton } from "../ui";
import { ListItemIcon } from "../ui";
import { Menu } from "../ui";
import { MenuItem } from "../ui";
import { Typography } from "../ui";
import { Show, createSignal } from "solid-js";
import { For } from "solid-js";
import type { InstanceBackup } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { ConfirmDialog } from "../design-system/ConfirmDialog";
import { useBackups, useCreateBackup, useDeleteBackup, useRestoreBackup } from "../hooks/queries";
import { fmtBytes, fmtDateTime } from "../lib/format";
import { toast } from "../stores/toastStore";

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
    <Card id={props.scrollKey} sx={{ p: 2.5, scrollMarginTop: 10 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, pb: 1 }}>
        <AppIcon name="backup" size={22} />
        <Typography variant="subtitle1" sx={{ flex: 1, fontWeight: 600 }}>
          备份与还原
        </Typography>
        <Button
          size="small"
          variant="contained"
          startIcon={<AppIcon name="add" filled size={16} />}
          onClick={() =>
            create.mutate(undefined, {
              onSuccess: (b) => toast.success(`备份完成：${b.label ?? b.fileName}`),
              onError: (err) => toast.error(err instanceof Error ? err.message : "备份失败"),
            })
          }
          disabled={create.isPending}
        >
          {create.isPending ? "备份中…" : "创建备份"}
        </Button>
      </Box>
      <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1.5 }}>
        备份为自包含压缩包，包含存档、配置与 Mod；删除实例后备份仍会保留，可用于还原。
      </Typography>
      <BackupRows
        instanceId={props.instanceId}
        restore={restore}
        remove={remove}
      />
    </Card>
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

  const openMenu = (e: MouseEvent, b: InstanceBackup): void => {
    setAnchor({ el: e.currentTarget as HTMLElement, backup: b });
  };

  return (
    <Show
      when={!backups.isPending}
      fallback={<Typography variant="caption" sx={{ color: "text.secondary" }}>读取中…</Typography>}
    >
      <Show
        when={list().length > 0}
        fallback={
          <Box sx={{ py: 2.5, textAlign: "center", borderRadius: 2, bgcolor: "surfaceContainerLow" }}>
            <AppIcon name="backup_table" size={30} />
            <Typography variant="body2" sx={{ color: "text.secondary", mt: 1 }}>
              还没有备份。点击右上角「创建备份」可保存当前状态。
            </Typography>
          </Box>
        }
      >
        <>
          <Box sx={{ display: "grid", gap: 0.75 }}>
            <For each={list()}>
              {(b) => (
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1.5,
                    px: 1.5,
                    py: 1,
                    borderRadius: 1.5,
                    bgcolor: "surfaceContainerLow",
                  }}
                >
                  <AppIcon name="archive" size={18} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                      {b.label ?? b.fileName}
                    </Typography>
                    <Typography variant="caption" sx={{ color: "text.secondary" }}>
                      {fmtDateTime(b.createdAt)} · {KIND_LABELS[b.kind] ?? b.kind} · {fmtBytes(b.sizeBytes)} · {b.fileCount} 个文件
                    </Typography>
                  </Box>
                  <IconButton size="small" aria-label="备份操作" onClick={(e: MouseEvent) => openMenu(e, b)}>
                    <AppIcon name="more_vert" size={18} />
                  </IconButton>
                </Box>
              )}
            </For>
          </Box>

          <Menu
            anchorEl={anchor()?.el ?? null}
            open={anchor() !== null}
            onClose={() => setAnchor(null)}
          >
            <MenuItem
              onClick={() => {
                const cur = anchor();
                if (cur) setRestoreTarget(cur.backup);
                setAnchor(null);
              }}
            >
              <ListItemIcon><AppIcon name="restore" size={18} /></ListItemIcon>
              还原到此备份
            </MenuItem>
            <MenuItem
              onClick={() => {
                const cur = anchor();
                if (cur) setDeleteTarget(cur.backup);
                setAnchor(null);
              }}
              sx={{ color: "error.main" }}
            >
              <ListItemIcon><AppIcon name="delete" size={18} /></ListItemIcon>
              删除备份
            </MenuItem>
          </Menu>

          <ConfirmDialog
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
                onSuccess: (r) => {
                  setRestoreTarget(null);
                  toast.success(`还原完成（${r.fileCount} 个文件）`);
                },
                onError: (err) => toast.error(err instanceof Error ? err.message : "还原失败"),
              });
            }}
          />

          <ConfirmDialog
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
        </>
      </Show>
    </Show>
  );
}
