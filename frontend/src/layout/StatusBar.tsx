import { createMemo, createSignal, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { AccountProfilePanel } from "../components/AccountProfilePanel";
import { Avatar } from "../fabrickit";
import { useAccounts, useHealth } from "../hooks/queries";
import { downloadStore } from "../stores/downloadStore";
import { launchStore } from "../stores/launchStore";
import { uiStore } from "../stores/uiStore";
import { wsStore } from "../stores/wsStore";
import { fmtSpeed } from "../lib/format";

export function StatusBar(): JSX.Element {
  const navigate = useNavigate();
  const health = useHealth();
  const accounts = useAccounts();
  const connected = wsStore((state) => state.connected);
  const overrides = downloadStore((state) => state.overrides);
  const launchStates = launchStore((state) => state.byInstance);
  const currentAccountId = uiStore((state) => state.currentAccountId);
  const setCurrentAccount = uiStore((state) => state.setCurrentAccount);
  const [anchor, setAnchor] = createSignal<HTMLButtonElement | null>(null);

  const active = createMemo(() => Object.values(overrides()).filter((task) => task.status === "downloading"));
  const speed = createMemo(() => active().reduce((sum, task) => sum + task.speedBps, 0));
  const queued = createMemo(() => Object.values(overrides()).filter((task) => task.status === "pending").length);
  const running = createMemo(() => Object.values(launchStates()).filter((state) => state.phase === "running").length);
  const account = createMemo(() =>
    accounts.data?.find((item) => item.id === currentAccountId())
    ?? accounts.data?.find((item) => item.type === "yggdrasil")
    ?? accounts.data?.[0]
    ?? null,
  );
  const profile = createMemo(() => {
    const current = account();
    return current?.profiles.find((item) => item.isActive) ?? current?.profiles[0];
  });
  const status = createMemo(() => {
    if (connected() && health.isSuccess) return { tone: "ok", label: "服务已连接" };
    if (health.isError) return { tone: "error", label: "后端未连接" };
    if (connected()) return { tone: "warn", label: "正在同步" };
    return { tone: "idle", label: "等待服务" };
  });
  const open = () => anchor() !== null;

  return (
    <footer class="fk-statusbar">
      <div class="fk-statusbar__status" role="status" aria-live="polite" data-tone={status().tone}>
        <span class="fk-statusbar__dot" aria-hidden="true" />
        <span>{status().label}</span>
        <Show when={health.data}>
          <span class="fk-statusbar__sep">·</span>
          <span class="fk-statusbar__muted">v{health.data!.version}</span>
        </Show>
      </div>

      <Show when={active().length > 0 || queued() > 0}>
        <A href="/downloads" class="fk-statusbar__item">
          <AppIcon name="downloading" size={13} />
          <span>{active().length + queued()} 个任务</span>
          <Show when={speed() > 0}><strong>{fmtSpeed(speed())}</strong></Show>
        </A>
      </Show>

      <Show when={running() > 0}>
        <A href="/instances" class="fk-statusbar__item is-live">
          <span class="fk-statusbar__pulse" aria-hidden="true" />
          <span>{running()} 个游戏运行中</span>
        </A>
      </Show>

      <div class="fk-statusbar__spacer" />

      <button
        type="button"
        class="fk-statusbar__account"
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-label={account() ? `当前账户 ${account()!.username}` : "选择账户"}
        onClick={(event) => setAnchor(open() ? null : event.currentTarget)}
      >
        <Avatar
          name={profile()?.name ?? account()?.username ?? "?"}
          src={profile()?.avatarUrl}
          size="sm"
          tone={account()?.type === "yggdrasil" ? "skin" : "neutral"}
        />
        <span>{account()?.username ?? "未选择账户"}</span>
      </button>

      <AccountProfilePanel
        open={open()}
        anchor={anchor()}
        account={account()}
        accounts={accounts.data ?? []}
        onClose={() => setAnchor(null)}
        onSelect={(id) => {
          setCurrentAccount(id);
          setAnchor(null);
        }}
        onManage={() => {
          setAnchor(null);
          navigate("/accounts");
        }}
      />
    </footer>
  );
}
