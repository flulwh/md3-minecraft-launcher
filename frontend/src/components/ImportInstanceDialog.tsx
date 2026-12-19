import { Box } from "../ui";
import { Button } from "../ui";
import { Dialog } from "../ui";
import { DialogActions } from "../ui";
import { DialogContent } from "../ui";
import { DialogTitle } from "../ui";
import { Typography } from "../ui";
import { createSignal, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { useImportInstance } from "../hooks/queries";
import { toast } from "../stores/toastStore";

export function ImportInstanceDialog(props: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const importMut = useImportInstance();
  let inputRef: HTMLInputElement | undefined;
  const [selected, setSelected] = createSignal<string>("");

  const pick = (): void => inputRef?.click();

  const onFile = (file: File | undefined): void => {
    if (!file) return;
    setSelected(file.name);
    importMut.mutate(file, {
      onSuccess: (r) => {
        toast.success(`已导入「${r.instance.name}」（${r.fileCount} 个文件）`);
        setSelected("");
        props.onClose();
        if (r.pendingInstall) {
          // Shared game files are not included in instance exports.
          navigate(`/instances/${r.instance.id}`);
          toast.info("该实例需要继续安装并验证基础游戏");
        } else {
          navigate(`/instances/${r.instance.id}`);
        }
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : "导入失败"),
    });
  };

  return (
    <Dialog open={props.open} onClose={importMut.isPending ? undefined : props.onClose} maxWidth="xs" fullWidth>
      <DialogTitle>导入实例</DialogTitle>
      <DialogContent sx={{ pb: 1 }}>
        <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
          支持 MD3 实例包（.zip）及仅包含覆盖文件的 Modrinth 整合包（.mrpack）；引用外部文件的整合包暂不支持。导入后需要安装基础游戏。
        </Typography>
        <input
          ref={inputRef}
          type="file"
          accept=".zip,.mrpack,application/zip,application/x-zip-compressed"
          hidden
          onChange={(e) => onFile(e.currentTarget.files?.[0])}
        />
        <Box
          role="button"
          tabIndex={0}
          onClick={importMut.isPending ? undefined : pick}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Enter" && !importMut.isPending) pick();
          }}
          sx={{
            p: 3,
            borderRadius: 2,
            border: 1,
            borderColor: "outline",
            borderStyle: "dashed",
            textAlign: "center",
            cursor: importMut.isPending ? "default" : "pointer",
            "&:hover": importMut.isPending ? {} : { bgcolor: "surfaceContainerLow" },
          }}
        >
          <Typography variant="body2" sx={{ color: importMut.isPending ? "text.disabled" : "text.primary" }}>
            {selected() ? selected() : "点击选择 .zip 或 .mrpack 文件"}
          </Typography>
          <Show when={importMut.isPending}>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>
              正在导入…
            </Typography>
          </Show>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={props.onClose} disabled={importMut.isPending}>
          取消
        </Button>
      </DialogActions>
    </Dialog>
  );
}
