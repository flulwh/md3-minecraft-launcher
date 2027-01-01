import { createSignal, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Button, Dialog, FileDrop, Spinner, TextInput } from "../fabrickit";
import { useImportInstance, useImportInstanceSource } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import type { ImportResult } from "../api/types";

export function ImportInstanceDialog(props: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const importMut = useImportInstance();
  const sourceMut = useImportInstanceSource();
  const [selected, setSelected] = createSignal<string>("");
  const [source, setSource] = createSignal("");
  const busy = () => importMut.isPending || sourceMut.isPending;

  const finish = (result: ImportResult): void => {
    toast.success(`已导入「${result.instance.name}」（${result.fileCount} 个文件）`);
    setSelected("");
    setSource("");
    props.onClose();
    navigate(`/instances/${result.instance.id}`);
    if (result.pendingInstall) {
      toast.info("该实例需要继续安装并验证基础游戏");
    }
  };

  const onFile = (file: File | undefined): void => {
    if (!file || busy()) return;
    setSelected(file.name);
    importMut.mutate(file, {
      onSuccess: finish,
      onError: (err) => {
        setSelected("");
        toast.error(err instanceof Error ? err.message : "导入失败");
      },
    });
  };

  const onSource = (): void => {
    const value = source().trim();
    if (!value || busy()) return;
    setSelected(value);
    sourceMut.mutate(value, {
      onSuccess: finish,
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
      description="支持 MD3 实例包、Modrinth、CurseForge、Technic 与 FTB，也可以粘贴项目链接或 ID。"
      busy={busy()}
      actions={<Button variant="ghost" onClick={props.onClose} disabled={busy()}>取消</Button>}
    >
      <div class="import-dialog">
        <FileDrop
          accept=".zip,.mrpack,application/zip,application/x-zip-compressed"
          onFile={onFile}
          disabled={busy()}
          label="点击选择 .zip 或 .mrpack 文件"
          hint="也可以把实例包拖放到这里"
        />
        <div class="import-source">
          <TextInput
            fullWidth
            value={source()}
            onInput={(event) => setSource(event.currentTarget.value)}
            placeholder="Modrinth / CurseForge / Technic / FTB 链接，或 ftb:编号"
            aria-label="整合包链接或项目 ID"
            disabled={busy()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onSource();
              }
            }}
          />
          <Button variant="soft" disabled={!source().trim() || busy()} loading={sourceMut.isPending} onClick={onSource}>
            从链接导入
          </Button>
        </div>
        <Show when={busy()}>
          <div class="import-pending" role="status">
            <Spinner size={14} />
            <span>正在导入{selected() ? `「${selected()}」` : ""}…</span>
          </div>
        </Show>
        <p class="import-note">
          <AppIcon name="info" size={13} />
          导入后会创建独立实例并解析 Minecraft 版本与加载器。CurseForge 需要 CURSEFORGE_API_KEY；FTB 请使用 ftb:编号 或官网链接。
        </p>
      </div>
    </Dialog>
  );
}
