import { createEffect, createMemo, createSignal, on } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { Button, Dialog, TextInput } from "../fabrickit";
import { useYggdrasilLogin } from "../hooks/queries";
import { toast } from "../stores/toastStore";

export function LittleSkinDialog(props: { open: boolean; onClose: () => void }) {
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  const login = useYggdrasilLogin();
  createEffect(on(() => props.open, (open) => {
    if (open && !login.isPending) login.reset();
  }, { defer: true }));
  const errorText = createMemo<string>(
    (prev) => (login.isError ? (login.error instanceof Error ? login.error.message : "登录失败，请检查邮箱与密码") : prev),
    "",
  );

  const valid = () => email().trim().length > 0 && password().length > 0;

  const submit = (): void => {
    login.mutate(
      { username: email().trim(), password: password() },
      {
        onSuccess: (account) => {
          toast.success(`已登录 ${account.username}`);
          setEmail("");
          setPassword("");
          props.onClose();
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "登录失败"),
      },
    );
  };

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      size="sm"
      class="account-dialog"
      icon={<AppIcon name="cloud" size={19} />}
      title="登录 LittleSkin"
      description="使用 LittleSkin 邮箱与密码登录，启动器会自动获取该账号下的游戏角色。若账号有多个角色，请先在 LittleSkin 选定默认角色。"
      busy={login.isPending}
      actions={
        <>
          <Button variant="ghost" onClick={props.onClose} disabled={login.isPending}>取消</Button>
          <Button variant="primary" onClick={submit} disabled={!valid()} loading={login.isPending}>
            登录
          </Button>
        </>
      }
    >
      <div class="login-form">
        <TextInput
          label="邮箱 / 用户名"
          fullWidth
          autofocus
          autocomplete="username"
          spellcheck={false}
          placeholder="name@example.com"
          value={email()}
          onInput={(event) => setEmail(event.currentTarget.value)}
        />
        <TextInput
          label="密码"
          fullWidth
          type="password"
          autocomplete="current-password"
          value={password()}
          onInput={(event) => setPassword(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.isComposing && valid() && !login.isPending) submit();
          }}
        />
        <div class="d-fold login-fold" data-open={login.isError ? "" : undefined} aria-hidden={!login.isError || undefined}>
          <div class="d-fold__inner">
            <div class="login-error" role="alert">
              <AppIcon name="error" size={14} />
              <span>{errorText()}</span>
            </div>
          </div>
        </div>
        <p class="login-note">
          <AppIcon name="lock" size={13} />
          <span>凭据仅保存在本机，用于获取并刷新 Minecraft 会话。</span>
        </p>
      </div>
    </Dialog>
  );
}
