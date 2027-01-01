import { For, Show, createMemo, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Avatar, Menu, MenuItem, MenuSeparator, Tip } from "../fabrickit";
import { useAccounts, useUpdateInstance } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";
import { toast } from "../stores/toastStore";
import { uiStore } from "../stores/uiStore";

/**
 * Shows which account the given instance will launch with and lets the user
 * switch it in place (UX #3). Selecting an account pins it to the instance
 * (`preferredAccountId`) and makes it the global current account; "跟随全局账户"
 * unpins so the instance follows the global default.
 */
export function AccountChip(props: { instanceId: string }) {
  const navigate = useNavigate();
  const accounts = useAccounts();
  const update = useUpdateInstance(() => props.instanceId);
  const [anchor, setAnchor] = createSignal<HTMLElement | null>(null);
  const currentAccountId = uiStore((s) => s.currentAccountId);

  const account = createMemo(() => {
    void accounts.data;
    void currentAccountId();
    return resolveAccount(props.instanceId);
  });
  const open = () => anchor() !== null;

  const selectAccount = (id: string | null): void => {
    setAnchor(null);
    if (id === null) {
      update.mutate({ preferredAccountId: null });
      toast.info("该实例将跟随全局当前账户");
      return;
    }
    const name = accounts.data?.find((a) => a.id === id)?.username ?? "";
    uiStore.getState().setCurrentAccount(id);
    update.mutate({ preferredAccountId: id });
    toast.success(`启动账户已切换为「${name}」`);
  };

  return (
    <>
      <Tip label={account() ? "切换启动账户" : "未选择账户，点击添加"}>
        <button
          type="button"
          class="fk-account-chip"
          aria-haspopup="menu"
          aria-expanded={open()}
          onClick={(event) => {
            event.stopPropagation();
            if (!accounts.data || accounts.data.length === 0) {
              navigate("/accounts");
              return;
            }
            setAnchor(event.currentTarget);
          }}
        >
          <Show when={account()} fallback={<AppIcon name="account_circle" size={14} />}>
            {(a) => (
              <>
                <Avatar
                  name={a().profiles.find((profile) => profile.isActive)?.name ?? a().username}
                  src={a().profiles.find((profile) => profile.isActive)?.avatarUrl ?? a().profiles[0]?.avatarUrl}
                  size="sm"
                />
                <span class="fk-account-chip__name">{a().username}</span>
              </>
            )}
          </Show>
          <AppIcon name="expand_more" size={12} />
        </button>
      </Tip>
      <Menu anchor={anchor()} open={open()} onClose={() => setAnchor(null)} label="选择启动账户">
        <For each={accounts.data ?? []}>
          {(a) => (
            <MenuItem
              icon={<AppIcon name="account_circle" size={16} />}
              active={account()?.id === a.id}
              onClick={() => selectAccount(a.id)}
            >
              {a.username}
            </MenuItem>
          )}
        </For>
        <Show when={accounts.data && accounts.data.length > 0}>
          <MenuSeparator />
          <MenuItem icon={<AppIcon name="sync" size={16} />} onClick={() => selectAccount(null)}>
            跟随全局账户
          </MenuItem>
        </Show>
      </Menu>
    </>
  );
}
