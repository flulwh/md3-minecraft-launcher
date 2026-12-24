import { createSignal, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Button, Dialog, FileDrop, Spinner } from "../fabrickit";
import { useImportInstance } from "../hooks/queries";
import { toast } from "../stores/toastStore";

export function ImportInstanceDialog(props: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const importMut = useImportInstance();
  const [selected, setSelected] = createSignal<string>("");

  const onFile = (file: File | undefined): void => {
    if (!file || importMut.isPending) return;
    setSelected(file.name);
    importMut.mutate(file, {
      onSuccess: (result) => {
        toast.success(`已导入「${result.instance.name}」（${result.fileCount} 个文件）`);
        setSelected("");
        props.onClose();
        navigate(`/instances/${result.instance.id}`);
        if (result.pendingInstall) {
          // Shared game files are not included in instance exports.
          toast.info("该实例需要继续安装并验证基础游戏");
        }
      },
      onError: (err) => {
        setSelected("");
        toast.error(err instanceof Error ? err.message : "导入失败");
      },
    });
  };

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      size="sm"
      icon={<AppIcon name="upload_file" size={19} />}
      title="导入实例"
      description="支持 MD3 实例包（.zip）与 Modrinth 整合包（.mrpack）。索引中的客户端文件会校验并下载，导入后仍需安装基础游戏。"
      busy={importMut.isPending}
      actions={<Button variant="ghost" onClick={props.onClose} disabled={importMut.isPending}>取消</Button>}
    >
      <div class="import-dialog">
        <FileDrop
          accept=".zip,.mrpack,application/zip,application/x-zip-compressed"
          onFile={onFile}
          disabled={importMut.isPending}
          label="点击选择 .zip 或 .mrpack 文件"
          hint="也可以把实例包拖放到这里"
        />
        <Show when={importMut.isPending}>
          <div class="import-pending" role="status">
            <Spinner size={14} />
            <span>正在导入{selected() ? `「${selected()}」` : ""}…</span>
          </div>
        </Show>
        <p class="import-note">
          <AppIcon name="info" size={13} />
          整合包会创建独立实例；索引中的外部文件会校验并下载，overrides 会合并到新实例中。
        </p>
      </div>
    </Dialog>
  );
}
