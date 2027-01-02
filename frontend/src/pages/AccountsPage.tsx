import { For, Show, createMemo, createSignal } from "solid-js";
import type { PublicAccount } from "../api/types";
import { AccountCard } from "../components/AccountCard";
import { LittleSkinDialog } from "../components/LittleSkinDialog";
import { OfflineAccountDialog } from "../components/OfflineAccountDialog";
import { MicrosoftAccountDialog } from "../components/MicrosoftAccountDialog";
import { AppIcon } from "../design-system/AppIcon";
import { useAccounts, useDeleteAccount, useRefreshAccount } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { uiStore } from "../stores/uiStore";
import { resolveAccount } from "../lib/actions";
import { Button, Confirm, EmptyState, ErrorState, PageHeader, Skeleton } from "../fabrickit";
import { OfficialMore } from "../features/OfficialGroup";

export function AccountsPage() {
  const accounts = useAccounts();
  const deleteAccount = useDeleteAccount();
  const refreshAccount = useRefreshAccount();
  const [littleSkinOpen, setLittleSkinOpen] = createSignal(false);
  const [offlineOpen, setOfflineOpen] = createSignal(false);
  const [microsoftOpen, setMicrosoftOpen] = createSignal(false);
  const [removing, setRemoving] = createSignal<PublicAccount | null>(null);
  const [refreshingId, setRefreshingId] = createSignal<string | null>(null);
  const currentAccountId = uiStore((s) => s.currentAccountId);
  const setCurrentAccount = uiStore((s) => s.setCurrentAccount);

  const current = createMemo(() => {
    void currentAccountId();
    void accounts.data;
    return resolveAccount();
  });
  const currentName = () => current()?.username;
  const onlineCount = () => accounts.data?.filter((a) => a.type === "yggdrasil" || a.type === "microsoft").length ?? 0;
  const offlineCount = () => (accounts.data?.length ?? 0) - onlineCount();
  const refreshProfile = (account: PublicAccount) => {
    if (refreshingId() !== null) return;
    setRefreshingId(account.id);
    refreshAccount.mutate(account.id, {
      onSuccess: () => toast.success(`已刷新「${account.username}」的头像与皮肤资料`),
      onError: (error) => toast.error(error instanceof Error ? error.message : "刷新皮肤资料失败"),
      onSettled: () => setRefreshingId((current) => (current === account.id ? null : current)),
    });
  };

  return (
    <div class="fabric-page page page--accounts">
      <PageHeader
        eyebrow="身份"
        title="账户"
        description="管理用于启动游戏的 Minecraft 账户；每个实例可以单独指定启动身份。"
        meta={
          <span class="page-meta">
            <strong>{accounts.data?.length ?? 0}</strong> 个账户
            <span class="home-hero__dot" />
            <strong>{onlineCount()}</strong> 个在线
            <span class="home-hero__dot" />
            <strong>{offlineCount()}</strong> 个离线
            <Show when={currentName()}>
              <span class="home-hero__dot" />
              当前为 <strong>{currentName()}</strong>
            </Show>
          </span>
        }
        actions={
          <>
            <Button variant="ghost" icon={<AppIcon name="person_add" size={16} />} onClick={() => setOfflineOpen(true)}>
              添加离线账户
            </Button>
            <Button variant="soft" icon={<AppIcon name="login" size={16} />} onClick={() => setMicrosoftOpen(true)}>
              登录微软正版
            </Button>
            <Button variant="primary" icon={<AppIcon name="login" size={16} />} onClick={() => setLittleSkinOpen(true)}>
              登录 LittleSkin
            </Button>
          </>
        }
      />

      <div class="accounts-note">
        <span class="accounts-note__icon"><AppIcon name="verified_user" size={16} /></span>
        <p>微软正版与 LittleSkin 都可校验皮肤与身份；离线账户仅在本机使用，适合单人或本地联机。</p>
      </div>

      <Show when={accounts.isLoading}>
        <div class="account-grid" aria-busy="true" aria-label="正在载入账户">
          <For each={[0, 1, 2]}>
            {() => (
              <div class="fk-card account-skeleton">
                <div class="account-card__head">
                  <Skeleton width={44} height={44} radius={15} />
                  <div class="account-card__loading-lines">
                    <Skeleton width="52%" height={13} />
                    <Skeleton width="78%" height={9} />
                  </div>
                </div>
                <Skeleton width="62%" height={19} radius={999} />
                <Skeleton width="100%" height={28} radius={9} />
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={accounts.error}>
        {(error) => <ErrorState error={error()} onRetry={() => void accounts.refetch()} title="无法载入账户列表" />}
      </Show>

      <Show when={!accounts.isLoading && !accounts.error && (accounts.data?.length ?? 0) === 0}>
        <EmptyState
          icon={<AppIcon name="person_off" size={26} />}
          title="还没有账户"
          description="登录微软正版或 LittleSkin 以使用在线皮肤与鉴权，或创建离线账户快速进入游戏。"
          action={
            <div class="empty-actions">
              <Button variant="primary" icon={<AppIcon name="login" size={16} />} onClick={() => setMicrosoftOpen(true)}>登录微软正版</Button>
              <Button variant="soft" icon={<AppIcon name="login" size={16} />} onClick={() => setLittleSkinOpen(true)}>登录 LittleSkin</Button>
              <Button variant="ghost" icon={<AppIcon name="person_add" size={16} />} onClick={() => setOfflineOpen(true)}>离线账户</Button>
            </div>
          }
        />
      </Show>

      <Show when={(accounts.data?.length ?? 0) > 0}>
        <div class="account-grid">
          <For each={accounts.data ?? []}>
            {(account) => (
              <AccountCard
                account={account}
                onSwitch={() => setCurrentAccount(account.id)}
                onRemove={() => setRemoving(account)}
                onRefresh={() => refreshProfile(account)}
                refreshing={refreshingId() === account.id}
              />
            )}
          </For>
        </div>
      </Show>

      <OfficialMore page="accounts" label="账户工具" />

      <LittleSkinDialog open={littleSkinOpen()} onClose={() => setLittleSkinOpen(false)} />
      <MicrosoftAccountDialog open={microsoftOpen()} onClose={() => setMicrosoftOpen(false)} />
      <OfflineAccountDialog open={offlineOpen()} onClose={() => setOfflineOpen(false)} />

      <Confirm
        open={removing() !== null}
        onClose={() => setRemoving(null)}
        title={`移除账户「${removing()?.username ?? ""}」？`}
        danger
        confirmText="移除"
        loading={deleteAccount.isPending}
        message={
          removing()?.type === "offline"
            ? "将从启动器中删除该离线账户。已创建的实例不会被删除。"
            : "将清除本机保存的登录凭据；下次使用需要重新登录。"
        }
        onConfirm={() => {
          const target = removing();
          if (!target) return;
          deleteAccount.mutate(target.id, {
            onSuccess: () => {
              if (currentAccountId() === target.id) setCurrentAccount(null);
              setRemoving(null);
            },
            onError: (error) => toast.error(error instanceof Error ? error.message : "移除账户失败"),
          });
        }}
      />
    </div>
  );
}
