import { Button } from "../ui";
import { Dialog } from "../ui";
import { DialogActions } from "../ui";
import { DialogContent } from "../ui";
import { DialogTitle } from "../ui";
import { TextField } from "../ui";
import { createSignal } from "solid-js";
import { useOfflineLogin } from "../hooks/queries";
import { toast } from "../stores/toastStore";

export function OfflineAccountDialog(props: { open: boolean; onClose: () => void }) {
  const [username, setUsername] = createSignal("");
  const login = useOfflineLogin();

  const valid = () => username().trim().length >= 1 && username().trim().length <= 16;

  return (
    <Dialog open={props.open} onClose={props.onClose} maxWidth="xs" fullWidth>
      <DialogTitle>添加离线账户</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          fullWidth
          label="用户名"
          value={username()}
          onChange={(e: Event) => setUsername((e.target as HTMLInputElement).value)}
          error={username().length > 0 && !valid()}
          helperText="1–16 个字符，仅用于离线会话标识"
          inputProps={{ maxLength: 16 }}
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key === "Enter" && valid() && !login.isPending) submit();
          }}
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={props.onClose}>取消</Button>
        <Button
          variant="contained"
          disabled={!valid() || login.isPending}
          onClick={() => submit()}
        >
          {login.isPending ? "创建中…" : "创建"}
        </Button>
      </DialogActions>
    </Dialog>
  );

  function submit(): void {
    login.mutate(username().trim(), {
      onSuccess: (account) => {
        toast.success(`已创建离线账户 ${account.username}`);
        setUsername("");
        props.onClose();
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : "创建失败"),
    });
  }
}
