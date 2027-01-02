import { createEffect, createMemo, createSignal, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { AccountProfilePanel } from "../components/AccountProfilePanel";
import { LaunchButton } from "../components/LaunchButton";
import { Avatar, Button, Select } from "../fabrickit";
import { useAccounts, useHistorySessions, useInstanceReadiness, useInstances, useJavaEnsure } from "../hooks/queries";
import { fmtBytes, loaderLabel } from "../lib/format";
import { toast } from "../stores/toastStore";
import { launchStore } from "../stores/launchStore";
import { uiStore } from "../stores/uiStore";
import { downloadStore } from "../stores/downloadStore";
import { DockQuickActions } from "../features/OfficialGroup";

function accountKind(type: string | undefined): string {
  if (type === "yggdrasil") return "LittleSkin";
  if (type === "microsoft") return "微软账户";
  if (type === "offline") return "离线账户";
  return "尚未选择";
}

export function LaunchDock(): JSX.Element {
  const navigate = useNavigate();
  const instances = useInstances();
  const accounts = useAccounts();
  const history = useHistorySessions(20);
  const ensureJava = useJavaEnsure();
  const selectedId = uiStore((state) => state.currentInstanceId);
  const setSelectedId = uiStore((state) => state.setCurrentInstance);
  const currentAccountId = uiStore((state) => state.currentAccountId);
  const setCurrentAccount = uiStore((state) => state.setCurrentAccount);
  const launchStates = launchStore((state) => state.byInstance);
  const overrides = downloadStore((state) => state.overrides);
  const [anchor, setAnchor] = createSignal<HTMLButtonElement | null>(null);

  const lastPlayedId = createMemo(() => history.data?.sessions?.[0]?.instanceId ?? null);
  const current = createMemo(() => {
    const list = instances.data ?? [];
    const selected = selectedId();
    const states = launchStates();
    return list.find((instance) => instance.id === selected)
      ?? list.find((instance) => ["running", "launching", "preparing", "downloading"].includes(states[instance.id]?.phase ?? ""))
      ?? list.find((instance) => instance.id === lastPlayedId())
      ?? list[0]
      ?? null;
  });
  const readiness = useInstanceReadiness(() => current()?.id);
  createEffect(() => {
    const id = current()?.id ?? null;
    if (id && id !== selectedId()) setSelectedId(id);
  });
  const account = createMemo(() => {
    const list = accounts.data ?? [];
    const pinned = current()?.preferredAccountId;
    return list.find((item) => item.id === pinned)
      ?? list.find((item) => item.id === currentAccountId())
      ?? list.find((item) => item.type === "microsoft" || item.type === "yggdrasil")
      ?? list[0]
      ?? null;
  });
  const profile = createMemo(() => account()?.profiles.find((item) => item.isActive) ?? account()?.profiles[0]);
  const activeDownloads = createMemo(() =>
    Object.values(overrides()).filter((task) => task.status === "downloading" || task.status === "pending").length,
  );
  const options = createMemo(() =>
    (instances.data ?? []).map((instance) => ({
      value: instance.id,
      label: instance.name,
      description: `Minecraft ${instance.minecraftVersion} · ${loaderLabel(instance.loader)}`,
    })),
  );
  const ready = () => readiness.data?.ready === true;
  const missing = () => readiness.data?.items.find((item) => !item.ok);

  return (
    <footer class="fk-dock">
      <div class="fk-dock__main">
      <button
        type="button"
        class="fk-dock__account"
        aria-haspopup="dialog"
        aria-expanded={anchor() !== null}
        aria-label={account() ? `当前账户 ${account()!.username}` : "选择账户"}
        onClick={(event) => setAnchor(anchor() ? null : event.currentTarget)}
      >
        <Avatar
          name={profile()?.name ?? account()?.username ?? "?"}
          src={profile()?.avatarUrl}
          size="md"
          tone={account() ? "skin" : "neutral"}
        />
        <span class="fk-dock__account-text">
          <strong>{account()?.username ?? "添加账户"}</strong>
          <small>{accountKind(account()?.type)}</small>
        </span>
      </button>

      <div class="fk-dock__instance">
        <Show
          when={current()}
          fallback={
            <button type="button" class="fk-dock__empty" onClick={() => navigate("/instances")}>
              还没有实例，先去创建一个
            </button>
          }
        >
          {(instance) => (
            <>
              <Select
                class="fk-dock__select"
                options={options()}
                value={instance().id}
                onChange={(value) => setSelectedId(value)}
                ariaLabel="选择要启动的实例"
                size="sm"
              />
              <span class="fk-dock__meta">
                Minecraft {instance().minecraftVersion} · {loaderLabel(instance().loader)}
                {instance().loaderVersion ? ` ${instance().loaderVersion}` : ""}
              </span>
            </>
          )}
        </Show>
      </div>

      <div class="fk-dock__status" role="status">
        <Show when={activeDownloads() > 0}>
          <A href="/downloads" class="fk-dock__chip">
            <AppIcon name="downloading" size={14} />
            {activeDownloads()} 个下载
          </A>
        </Show>
        <Show
          when={current()}
          fallback={<span class="fk-dock__ready" data-tone="idle">等待实例</span>}
        >
          {(instance) => (
            <span class="fk-dock__ready" data-tone={ready() ? "ok" : "warn"}>
              <AppIcon name={ready() ? "check_circle" : "info"} size={14} />
              {ready() ? "已就绪" : missing()?.label ?? "检查启动条件"}
              <span class="fk-dock__sep">·</span>
              Java {readiness.data?.requiredJava ?? "—"}
              <span class="fk-dock__sep">·</span>
              内存 {fmtBytes(instance().memoryMaxMb * 1024 * 1024)}
            </span>
          )}
        </Show>
        <Show when={missing()?.action === "java" && current()}>
          <Button
            size="sm"
            variant="soft"
            loading={ensureJava.isPending}
            onClick={() => {
              const version = current()?.minecraftVersion;
              if (!version) return;
              ensureJava.mutate(version, {
                onSuccess: (result) => {
                  toast.success(result.downloaded ? `已下载并检测 Java ${result.runtime.majorVersion}` : `已找到 Java ${result.runtime.majorVersion}`);
                  void readiness.refetch();
                },
                onError: (err) => toast.error(err instanceof Error ? err.message : "Java 准备失败"),
              });
            }}
          >
            下载 Java
          </Button>
        </Show>
        <Show when={missing()?.action === "account"}>
          <Button size="sm" variant="ghost" onClick={() => navigate("/accounts")}>添加账户</Button>
        </Show>
      </div>

      <div class="fk-dock__launch">
        <Show when={current()} fallback={<Button variant="primary" onClick={() => navigate("/instances")}>创建实例</Button>}>
          {(instance) => <LaunchButton instanceId={instance().id} size="large" />}
        </Show>
        <span class="fk-dock__enter">Enter</span>
      </div>
      </div>
      <DockQuickActions />

      <AccountProfilePanel
        open={anchor() !== null}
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
