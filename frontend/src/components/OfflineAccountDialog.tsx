import { createSignal } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { Button, Dialog, TextInput } from "../fabrickit";
import { useOfflineLogin } from "../hooks/queries";
import { toast } from "../stores/toastStore";

export function OfflineAccountDialog(props: { open: boolean; onClose: () => void }) {
  const [username, setUsername] = createSignal("");
  const login = useOfflineLogin();

  const valid = () => username().trim().length >= 1 && username().trim().length <= 16;

  const submit = (): void => {
    login.mutate(username().trim(), {
      onSuccess: (account) => {
        toast.success(`已创建离线账户 ${account.username}`);
        setUsername("");
        props.onClose();
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : "创建失败"),
    });
  };

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      size="sm"
      class="account-dialog"
      icon={<AppIcon name="person_add" size={19} />}
      title="添加离线账户"
      description="离线账户只在本机使用，适合单人或局域网联机；不会校验皮肤与身份。"
      busy={login.isPending}
      actions={
        <>
          <Button variant="ghost" onClick={props.onClose} disabled={login.isPending}>取消</Button>
          <Button variant="primary" onClick={submit} disabled={!valid()} loading={login.isPending}>
            创建账户
          </Button>
        </>
      }
    >
      <TextInput
        label="用户名"
        fullWidth
        autofocus
        spellcheck={false}
        autocomplete="off"
        value={username()}
        onInput={(event) => setUsername(event.currentTarget.value)}
        maxLength={16}
        placeholder="1–16 个字符"
        hint="仅用于离线会话中的玩家名，可随时移除。"
        error={username().length > 0 && !valid() ? "用户名需要 1–16 个字符" : undefined}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.isComposing && valid() && !login.isPending) submit();
        }}
      />
    </Dialog>
  );
}
