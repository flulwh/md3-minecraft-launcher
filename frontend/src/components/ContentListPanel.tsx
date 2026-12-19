import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { Chip } from "../ui";
import { Divider } from "../ui";
import { IconButton } from "../ui";
import { Stack } from "../ui";
import { Switch } from "../ui";
import { Typography } from "../ui";
import { For, Show, createSignal } from "solid-js";
import type { ContentKind } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { ConfirmDialog } from "../design-system/ConfirmDialog";
import { StateView } from "../design-system/StateView";
import {
  useContent,
  useContentDir,
  useRemoveContent,
  useToggleContent,
  useUploadContent,
} from "../hooks/queries";
import { fmtBytes } from "../lib/format";
import { toast } from "../stores/toastStore";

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
  let fileInputRef: HTMLInputElement | undefined;
  const [pendingDelete, setPendingDelete] = createSignal<string | null>(null);
  const [pendingToggle, setPendingToggle] = createSignal<string | null>(null);
  const [dragOver, setDragOver] = createSignal(false);

  const accepted = () => props.accept ?? ACCEPT[props.kind];
  const expectedExt = () => EXT[props.kind];
  const entries = () => list.data ?? [];

  const tryImport = (file: File | undefined): void => {
    if (!file) return;
    if (upload.isPending) return;
    upload.mutate(file, {
      onSuccess: (r) => toast.success(`已导入 ${r.imported}`),
      onError: (err) => toast.error(err instanceof Error ? err.message : "导入失败"),
    });
  };

  const confirmRemove = (fileName: string): void => {
    remove.mutate(fileName, {
      onSuccess: () => {
        setPendingDelete(null);
        toast.success(`已删除 ${fileName}`);
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : "删除失败"),
    });
  };

  return (
    <Card
      onDragOver={(e: DragEvent) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e: DragEvent) => {
        if (e.currentTarget === e.target || !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) {
          setDragOver(false);
        }
      }}
      onDrop={(e: DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        tryImport(e.dataTransfer?.files?.[0]);
      }}
      sx={{ p: { xs: 2, md: 2.5 }, position: "relative" }}
    >
      <Show when={dragOver()}>
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            zIndex: 5,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 2,
            bgcolor: "primary.container",
            color: "primary.onContainer",
            border: 2,
            borderStyle: "dashed",
            borderColor: "primary.main",
          }}
        >
          <Typography sx={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 1 }}>
            <AppIcon name="upload_file" size={22} filled />
            释放以导入 {expectedExt()}
          </Typography>
        </Box>
      </Show>

      <input
        ref={fileInputRef}
        type="file"
        accept={accepted()}
        hidden
        onChange={(e: Event) => {
          const input = e.currentTarget as HTMLInputElement;
          tryImport(input.files?.[0]);
          input.value = "";
        }}
      />
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5, mb: 2 }}>
        <AppIcon name={props.icon} size={26} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            {props.title}
            <Chip size="small" sx={{ ml: 1 }} label={`${entries().length} 项`} variant="outlined" />
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>
            {props.subtitle}
          </Typography>
          <Show when={props.kind !== "mod"}>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>
              开关仅记录启动器中的偏好，不会更改游戏内资源包或光影的启用状态。
            </Typography>
          </Show>
        </Box>
        <Box sx={{ display: "flex", gap: 0.75, flexShrink: 0 }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AppIcon name="upload_file" size={16} />}
            disabled={upload.isPending}
            onClick={() => fileInputRef?.click()}
          >
            {upload.isPending ? "导入中…" : "导入"}
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AppIcon name="folder_open" size={16} />}
            onClick={() => {
              if (dir.data) void window.launcher?.revealItem(dir.data.dir);
            }}
            disabled={!dir.data}
          >
            打开文件夹
          </Button>
        </Box>
      </Box>

      <Show
        when={!list.isError}
        fallback={
          <StateView loading={false} error={list.error} onRetry={() => void list.refetch()}>
            <></>
          </StateView>
        }
      >
        <Show
          when={!list.isPending}
          fallback={
            <Stack spacing={1.5} sx={{ pt: 0.5 }}>
              <For each={[0, 1, 2]}>
                {() => <Box sx={{ height: 48, borderRadius: 1.5, bgcolor: "surfaceContainer" }} />}
              </For>
            </Stack>
          }
        >
          <Show
            when={entries().length > 0}
            fallback={
              <Box sx={{ py: 5, textAlign: "center", color: "text.secondary" }}>
                <AppIcon name={props.icon} size={40} />
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {props.emptyHint}
                </Typography>
              </Box>
            }
          >
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
              <For each={entries()}>
                {(entry, i) => {
                  const toggling = () => pendingToggle() === entry.fileName && toggle.isPending;
                  const displayName = () => entry.fileName.replace(/\.jar?$|\.zip$|\.disabled$/gi, "");
                  return (
                    <Box component="li" sx={{ py: 1.25 }}>
                      <Show when={i() > 0}>
                        <Divider component="div" sx={{ mb: 1.25 }} />
                      </Show>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
                        <AppIcon name={entry.enabled ? "check_circle" : "block"} size={20} filled={entry.enabled} />
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography
                            variant="body2"
                            sx={{ fontWeight: 500, color: entry.enabled ? "text.primary" : "text.secondary", wordBreak: "break-all" }}
                          >
                            {displayName() || entry.fileName}
                          </Typography>
                          <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }}>
                            {entry.size > 0 ? fmtBytes(entry.size) : "文件夹"}
                            {entry.enabled ? "" : " · 已停用"}
                          </Typography>
                        </Box>
                        <Switch
                          size="small"
                          checked={entry.enabled}
                          disabled={pendingToggle() !== null && toggling()}
                          onClick={() => setPendingToggle(entry.fileName)}
                          onChange={() =>
                            toggle.mutate(
                              { fileName: entry.fileName, enabled: !entry.enabled },
                              {
                                onSettled: () => setPendingToggle(null),
                                onError: (err) =>
                                  toast.error(err instanceof Error ? err.message : "切换失败"),
                              },
                            )
                          }
                          inputProps={{ "aria-label": `切换 ${entry.fileName}` }}
                        />
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={`删除 ${entry.fileName}`}
                          onClick={() => setPendingDelete(entry.fileName)}
                        >
                          <AppIcon name="delete" size={18} />
                        </IconButton>
                      </Box>
                    </Box>
                  );
                }}
              </For>
            </Box>
          </Show>
        </Show>
      </Show>

      <ConfirmDialog
        open={pendingDelete() !== null}
        onClose={() => setPendingDelete(null)}
        title={`删除「${pendingDelete() ?? ""}」？`}
        danger
        confirmText="删除"
        loading={remove.isPending}
        message="将从实例的游戏目录中移除该文件，此操作不可恢复。"
        onConfirm={() => {
          const target = pendingDelete();
          if (target) confirmRemove(target);
        }}
      />
    </Card>
  );
}
