import { For, Show, createMemo, createSignal, createUniqueId } from "solid-js";
import type { MinecraftProfileInfo, ProfileTexture, PublicAccount } from "../api/types";
import { uiStore } from "../stores/uiStore";
import { AppIcon } from "../design-system/AppIcon";
import { Avatar, Badge, Button } from "../fabrickit";
import { useAccounts } from "../hooks/queries";
import { resolveAccount } from "../lib/actions";

function dashedUuid(value: string): string {
  const hex = value.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) return value;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function openExternal(url: string): void {
  const launcher = typeof window !== "undefined" ? window.launcher : undefined;
  if (launcher?.openExternal) {
    void launcher.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function TextureDetail(props: { label: string; texture?: ProfileTexture; kind: "skin" | "cape" }) {
  return (
    <Show
      when={props.texture}
      fallback={
        <div class="account-detail">
          <dt>{props.label}</dt>
          <dd class="account-detail__muted">未提供</dd>
        </div>
      }
    >
      {(texture) => (
        <div class="account-detail">
          <dt>{props.label}</dt>
          <dd>
            <div class="account-texture">
              <img
                class={`account-texture__img account-texture__img--${props.kind}`}
                src={texture().url}
                alt=""
                draggable={false}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
              <a
                class="account-texture__url"
                href={texture().url}
                title={texture().url}
                onClick={(event) => {
                  event.preventDefault();
                  openExternal(texture().url);
                }}
              >
                {texture().url}
              </a>
            </div>
          </dd>
        </div>
      )}
    </Show>
  );
}

function ProfileDetails(props: { profile: MinecraftProfileInfo; index: number }) {
  const skin = () => props.profile.skins?.[0];
  const cape = () => props.profile.capes?.[0];
  const model = () => {
    const value = skin()?.model;
    if (value === "slim") return "纤细（Alex）";
    if (value === "default") return "经典（Steve）";
    return "未提供";
  };
  return (
    <div class="account-profile">
      <div class="account-profile__head">
        <Avatar name={props.profile.name} src={props.profile.avatarUrl} size="md" tone="skin" />
        <div class="account-profile__identity">
          <div class="account-profile__name">
            <strong>{props.profile.name}</strong>
            <Show when={props.profile.isActive}>
              <Badge size="sm" tone="accent">登录角色</Badge>
            </Show>
            <Show when={props.index === 0 && !props.profile.isActive}>
              <Badge size="sm" tone="outline">主角色</Badge>
            </Show>
          </div>
        </div>
      </div>
      <dl class="account-profile__facts">
        <div class="account-detail">
          <dt>角色 UUID</dt>
          <dd><code>{dashedUuid(props.profile.id)}</code></dd>
        </div>
        <Show when={props.profile.avatarUrl}>
          {(avatar) => (
            <div class="account-detail">
              <dt>头像地址</dt>
              <dd>
                <a
                  class="account-detail__link"
                  href={avatar()}
                  title={avatar()}
                  onClick={(event) => {
                    event.preventDefault();
                    openExternal(avatar());
                  }}
                >
                  {avatar()}
                </a>
              </dd>
            </div>
          )}
        </Show>
        <div class="account-detail">
          <dt>皮肤模型</dt>
          <dd class={model() === "未提供" ? "account-detail__muted" : undefined}>{model()}</dd>
        </div>
        <TextureDetail label="皮肤纹理" texture={skin()} kind="skin" />
        <TextureDetail label="披风纹理" texture={cape()} kind="cape" />
      </dl>
    </div>
  );
}

export function AccountCard(props: {
  account: PublicAccount;
  onRemove: () => void;
  onSwitch: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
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
  const isMicrosoft = () => props.account.type === "microsoft";
  const isOnline = () => isYggdrasil() || isMicrosoft();
  const primaryProfile = () => props.account.profiles.find((p) => p.isActive) ?? props.account.profiles[0];
  const [expanded, setExpanded] = createSignal(false);
  const detailsId = createUniqueId();
  const uuid = () => primaryProfile()?.id ?? props.account.id;

  return (
    <article class="fk-card account-card" data-current={isCurrent() || undefined}>
      <header class="account-card__head">
        <Avatar
          name={props.account.username}
          src={primaryProfile()?.avatarUrl}
          size="lg"
          tone={isOnline() ? "skin" : "neutral"}
        />
        <div class="account-card__identity">
          <div class="account-card__name-line">
            <h3 title={props.account.username}>{props.account.username}</h3>
            <Show when={isCurrent()}>
              <Badge size="sm" tone="accent" dot>当前</Badge>
            </Show>
          </div>
          <span class="account-card__uuid" title={uuid()}>{dashedUuid(uuid())}</span>
        </div>
        <button
          type="button"
          class="account-card__toggle"
          aria-expanded={expanded()}
          aria-controls={detailsId}
          onClick={() => setExpanded((open) => !open)}
        >
          <span>{expanded() ? "收起" : "详情"}</span>
          <AppIcon name="expand_more" size={14} />
        </button>
      </header>

      <div class="account-card__badges">
        <Badge size="sm" tone={isOnline() ? "accent" : "outline"}>
          <AppIcon name={isOnline() ? "verified_user" : "person"} size={11} />
          {isMicrosoft() ? "微软正版" : isYggdrasil() ? "LittleSkin 账户" : "离线账户"}
        </Badge>
        <Show when={isOnline()}>
          <Badge size="sm" tone={props.account.hasStoredCredentials ? "success" : "warning"}>
            <AppIcon name={props.account.hasStoredCredentials ? "lock" : "lock_open"} size={11} />
            {props.account.hasStoredCredentials ? "凭据已保存" : "需重新登录"}
          </Badge>
        </Show>
        <Show when={props.account.profiles.length > 0}>
          <Badge size="sm" tone="outline">{props.account.profiles.length} 个角色</Badge>
        </Show>
      </div>

      <div class="d-fold account-card__fold" id={detailsId} data-open={expanded() ? "" : undefined} inert={!expanded()} aria-hidden={!expanded() || undefined}>
      <div class="d-fold__inner">
      <section class="account-details" aria-label="账户与角色资料">
        <h4 class="account-details__title">账户信息</h4>
        <dl class="account-details__facts">
          <div class="account-detail">
            <dt>账户 ID</dt>
            <dd><code>{props.account.id}</code></dd>
          </div>
          <div class="account-detail">
            <dt>资料模式</dt>
            <dd>{isMicrosoft() ? "微软正版" : isYggdrasil() ? "Yggdrasil（LittleSkin）" : "本地离线"}</dd>
          </div>
          <div class="account-detail">
            <dt>本地凭据</dt>
            <dd>{props.account.hasStoredCredentials ? "已保存" : "未保存"}</dd>
          </div>
          <Show when={props.account.authServer}>
          <div class="account-detail">
            <dt>认证服务器</dt>
            <dd>
              <a
                class="account-detail__link"
                href={props.account.authServer}
                title={props.account.authServer}
                onClick={(event) => {
                  event.preventDefault();
                  openExternal(props.account.authServer);
                }}
              >
                {props.account.authServer}
              </a>
            </dd>
          </div>
          </Show>
        </dl>

        <Show when={props.account.profiles.length > 0}>
          <h4 class="account-details__title">角色资料</h4>
          <For each={props.account.profiles}>
            {(profile, index) => <ProfileDetails profile={profile} index={index()} />}
          </For>
        </Show>
        <Show when={isYggdrasil()}>
          <p class="account-details__note">
            以上为通过 Yggdrasil 登录可获取的公开资料；邮箱、积分等站点 OAuth 信息需额外授权后才会返回。
          </p>
        </Show>
      </section>
      </div>
      </div>

      <footer class="account-card__foot">
        <Show
          when={!isCurrent()}
          fallback={<span class="account-card__current"><AppIcon name="check_circle" size={14} />当前启动账户</span>}
        >
          <Button size="sm" variant="soft" icon={<AppIcon name="swap_horiz" size={14} />} onClick={() => props.onSwitch()}>
            设为当前
          </Button>
        </Show>
        <div class="account-card__actions">
          <Show when={isYggdrasil() && props.onRefresh}>
            <Button
              size="sm"
              variant="ghost"
              loading={props.refreshing}
              disabled={props.refreshing}
              icon={<AppIcon name="refresh" size={14} />}
              onClick={() => props.onRefresh?.()}
            >
              刷新皮肤
            </Button>
          </Show>
          <Button size="sm" variant="ghost" class="account-card__remove" icon={<AppIcon name="delete" size={14} />} onClick={() => props.onRemove()}>
            移除
          </Button>
        </div>
      </footer>
    </article>
  );
}
