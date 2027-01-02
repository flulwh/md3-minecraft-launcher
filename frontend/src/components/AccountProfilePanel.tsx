import { For, Show, createEffect, createSignal, onCleanup, type JSX } from "solid-js";
import { Portal } from "solid-js/web";
import type { PublicAccount } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { Avatar, Button } from "../fabrickit";
import { createOverlayPresence } from "../fluid/dialogIsland";

function primaryProfile(account: PublicAccount) {
  return account.profiles.find((profile) => profile.isActive) ?? account.profiles[0];
}

function dashedUuid(value: string): string {
  const hex = value.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) return value;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function AccountProfilePanel(props: {
  open: boolean;
  anchor: HTMLElement | null;
  account: PublicAccount | null;
  accounts: PublicAccount[];
  onClose: () => void;
  onSelect: (id: string) => void;
  onManage: () => void;
}): JSX.Element {
  const [rect, setRect] = createSignal<{ top: number; left: number } | null>(null);
  const presence = createOverlayPresence(() => props.open);
  let panel: HTMLDivElement | undefined;

  const place = (): void => {
    const anchor = props.anchor;
    if (!anchor) return;
    const box = anchor.getBoundingClientRect();
    const width = panel?.offsetWidth ?? 320;
    const height = panel?.offsetHeight ?? 280;
    const side = anchor.closest(".dusk-side")?.getBoundingClientRect();
    const top = Math.max(8, Math.min(side ? box.bottom - height : box.top - height - 8, window.innerHeight - height - 8));
    const left = Math.min(Math.max(8, side ? side.right + 8 : box.right - width), window.innerWidth - width - 8);
    const current = rect();
    if (current?.top !== top || current.left !== left) setRect({ top, left });
  };

  createEffect(() => {
    if (!props.open) return;
    place();
    queueMicrotask(() => {
      place();
      panel?.focus({ preventScroll: true });
    });
    const onPointer = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (panel?.contains(target) || props.anchor?.contains(target)) return;
      props.onClose();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      props.onClose();
      props.anchor?.focus();
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    let frame = 0;
    const onResize = (): void => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; place(); });
    };
    window.addEventListener("resize", onResize);
    onCleanup(() => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      if (frame) window.cancelAnimationFrame(frame);
    });
  });

  const profile = () => (props.account ? primaryProfile(props.account) : undefined);
  const isMicrosoft = () => props.account?.type === "microsoft";
  const online = () => props.account?.type === "yggdrasil" || props.account?.type === "microsoft";

  return (
    <Portal>
      <Show when={presence.visible() && rect()}>
        <div
          ref={el => { panel = el; presence.ref(el); }}
          inert={!props.open}
          aria-hidden={!props.open || undefined}
          class="account-profile-panel"
          role="dialog"
          tabIndex={-1}
          aria-modal="false"
          aria-label="当前账户资料"
          style={{ top: `${rect()!.top}px`, left: `${rect()!.left}px` }}
        >
          <Show
            when={props.account}
            fallback={
              <div class="account-profile-panel__empty">
                <Avatar name="?" size="lg" tone="neutral" />
                <div>
                  <strong>尚未选择账户</strong>
                  <p>登录微软正版、LittleSkin 或创建离线账户后，即可在这里查看资料。</p>
                </div>
              </div>
            }
          >
            {(account) => (
              <>
                <header class="account-profile-panel__head">
                  <Avatar
                    name={profile()?.name ?? account().username}
                    src={profile()?.avatarUrl}
                    size="lg"
                    tone={online() ? "skin" : "neutral"}
                  />
                  <div class="account-profile-panel__identity">
                    <strong title={account().username}>{account().username}</strong>
                    <span>
                      {isMicrosoft() ? "微软正版 · 在线" : online() ? "LittleSkin · 在线" : "离线账户"}
                      <Show when={profile()?.name && profile()!.name !== account().username}>
                        {` · ${profile()!.name}`}
                      </Show>
                    </span>
                  </div>
                </header>
                <dl class="account-profile-panel__facts">
                  <div>
                    <dt>角色</dt>
                    <dd>{profile()?.name ?? "未提供"}</dd>
                  </div>
                  <div>
                    <dt>UUID</dt>
                    <dd title={profile()?.id ?? account().id}>{dashedUuid(profile()?.id ?? account().id)}</dd>
                  </div>
                  <div>
                    <dt>认证</dt>
                    <dd>{isMicrosoft() ? "Microsoft" : online() ? "Yggdrasil" : "本地离线"}</dd>
                  </div>
                </dl>
              </>
            )}
          </Show>

          <Show when={props.accounts.length > 1}>
            <div class="account-profile-panel__switch" role="listbox" aria-label="切换账户">
              <For each={props.accounts}>
                {(item) => {
                  const itemProfile = () => primaryProfile(item);
                  return (
                    <button
                      type="button"
                      class="account-profile-panel__option"
                      role="option"
                      aria-selected={props.account?.id === item.id}
                      onClick={() => props.onSelect(item.id)}
                    >
                      <Avatar
                        name={itemProfile()?.name ?? item.username}
                        src={itemProfile()?.avatarUrl}
                        size="sm"
                        tone={item.type === "yggdrasil" || item.type === "microsoft" ? "skin" : "neutral"}
                      />
                      <span class="account-profile-panel__name">{item.username}</span>
                      <Show when={props.account?.id === item.id}>
                        <AppIcon name="check" size={14} />
                      </Show>
                    </button>
                  );
                }}
              </For>
            </div>
          </Show>

          <div class="account-profile-panel__actions">
            <Button variant="soft" icon={<AppIcon name={props.account ? "settings" : "person_add"} size={14} />} onClick={props.onManage}>
              {props.account ? "前往账户" : "添加账户"}
            </Button>
          </div>
        </div>
      </Show>
    </Portal>
  );
}
