import { Show, createMemo } from "solid-js";
import type { PublicAccount } from "../api/types";
import { uiStore } from "../stores/uiStore";
import { AppIcon } from "../design-system/AppIcon";
import { Avatar, Badge, Button } from "../fabrickit";
import { useAccounts } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";

export function AccountCard(props: {
  account: PublicAccount;
  onRemove: () => void;
  onSwitch: () => void;
}) {
  const currentId = uiStore((s) => s.currentAccountId);
  const accounts = useAccounts();
  // The store may not pin an account yet; resolveAccount() applies the same
  // fallback the launcher uses (pinned → online → first), so the card that will
  // actually launch is always the one marked as current.
  const isCurrent = createMemo(() => {
    void currentId();
    void accounts.data;
    return resolveAccount()?.id === props.account.id;
  });
  const isYggdrasil = () => props.account.type === "yggdrasil";
  const uuid = () => props.account.profiles[0]?.id ?? props.account.id;

  return (
    <article class="fk-card account-card" data-current={isCurrent() || undefined}>
      <header class="account-card__head">
        <Avatar name={props.account.username} size="lg" tone={isYggdrasil() ? "skin" : "neutral"} />
        <div class="account-card__identity">
          <div class="account-card__name-line">
            <h3 title={props.account.username}>{props.account.username}</h3>
            <Show when={isCurrent()}>
              <Badge size="sm" tone="accent" dot>当前</Badge>
            </Show>
          </div>
          <span class="account-card__uuid" title={uuid()}>{uuid()}</span>
        </div>
        <span class="account-card__type" data-online={isYggdrasil() || undefined} title={isYggdrasil() ? "LittleSkin 在线账户" : "离线账户"}>
          <AppIcon name={isYggdrasil() ? "cloud" : "wifi_off"} size={13} />
        </span>
      </header>

      <div class="account-card__badges">
        <Badge size="sm" tone={isYggdrasil() ? "accent" : "outline"}>
          <AppIcon name={isYggdrasil() ? "verified_user" : "person"} size={11} />
          {isYggdrasil() ? "LittleSkin 账户" : "离线账户"}
        </Badge>
        <Show when={isYggdrasil()}>
          <Badge size="sm" tone={props.account.hasStoredCredentials ? "success" : "warning"}>
            <AppIcon name={props.account.hasStoredCredentials ? "lock" : "lock_open"} size={11} />
            {props.account.hasStoredCredentials ? "凭据已保存" : "需重新登录"}
          </Badge>
        </Show>
      </div>

      <footer class="account-card__foot">
        <Show
          when={!isCurrent()}
          fallback={<span class="account-card__current"><AppIcon name="check_circle" size={13} />当前启动账户</span>}
        >
          <Button size="sm" variant="soft" icon={<AppIcon name="swap_horiz" size={14} />} onClick={() => props.onSwitch()}>
            设为当前
          </Button>
        </Show>
        <Button size="sm" variant="ghost" class="account-card__remove" icon={<AppIcon name="delete" size={14} />} onClick={() => props.onRemove()}>
          移除
        </Button>
      </footer>
    </article>
  );
}
