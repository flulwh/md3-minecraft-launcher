import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onCleanup, untrack, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { Button, Spinner, TextInput } from "../fabrickit";
import { terracottaApi, type TerracottaStatus } from "../api/launcherApi";
import { startLaunch, resolveAccount } from "../lib/actions";
import { toast } from "../stores/toastStore";
import { usePageActive } from "../layout/KeepAlivePages";

const PROJECT_URL = "https://github.com/burningtnt/Terracotta";

const PHASE_TEXT: Record<string, string> = {
  missing: "首次使用会自动下载约 8 MB 的联机组件",
  stopped: "联机组件未运行",
  preparing: "正在准备联机组件…",
  unsupported: "当前系统暂不支持陶瓦联机",
  waiting: "已就绪",
  "host-scanning": "正在等待游戏世界",
  "host-starting": "正在创建房间…",
  "host-ok": "房间已开启",
  "guest-connecting": "正在查找房间…",
  "guest-starting": "正在连接房主…",
  "guest-ok": "已连接到房主",
  exception: "联机已中断",
};

const DIFFICULTY_TEXT: Record<string, string> = {
  EASIEST: "网络条件很好，预计很快连上",
  SIMPLE: "网络条件较好",
  MEDIUM: "网络条件一般，可能需要多等一会儿",
  TOUGH: "双方网络较难直连，可能连接失败",
};

const KIND_TEXT: Record<string, string> = { HOST: "房主", LOCAL: "我", GUEST: "成员" };

export function LanRoomPanel(props: { instanceId?: string }): JSX.Element {
  const pageActive = usePageActive();
  const [status, setStatus] = createSignal<TerracottaStatus | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [room, setRoom] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  let generation = 0;

  const phase = (): string => status()?.phase ?? "";
  const inSession = (): boolean => phase().startsWith("host-") || phase().startsWith("guest-");
  const player = (): string => resolveAccount(props.instanceId)?.username ?? "玩家";

  const apply = (next: TerracottaStatus): void => {
    setStatus((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  };

  const run = async (name: string, action: () => Promise<TerracottaStatus>): Promise<void> => {
    if (busy()) return;
    generation += 1;
    setBusy(name);
    setError(null);
    try {
      apply(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "联机操作失败");
    } finally {
      generation += 1;
      setBusy(null);
    }
  };

  const refresh = async (): Promise<TerracottaStatus | null> => {
    if (busy()) return null;
    const seen = generation;
    try {
      const next = await terracottaApi.status();
      if (seen !== generation) return null;
      apply(next);
      return next;
    } catch (err) {
      if (!status()) setError(err instanceof Error ? err.message : "读不到联机状态");
      return null;
    }
  };

  createEffect(() => {
    if (!pageActive()) return;
    let stopped = false;
    let timer: number | undefined;
    const tick = async (): Promise<void> => {
      await refresh();
      if (!stopped) timer = window.setTimeout(() => void tick(), 1000);
    };
    untrack(() => void (async () => {
      const first = await refresh();
      if (stopped) return;
      if (first?.phase === "stopped") await run("prepare", () => terracottaApi.prepare());
      if (!stopped) timer = window.setTimeout(() => void tick(), 1000);
    })());
    onCleanup(() => {
      stopped = true;
      window.clearTimeout(timer);
    });
  });

  const join = (): void => {
    if (!room().trim()) {
      setError("请输入房间码");
      return;
    }
    void run("join", () => terracottaApi.join(room(), player()));
  };

  const enter = async (): Promise<void> => {
    const url = status()?.url;
    if (!url) return;
    if (!props.instanceId) {
      setError("请先在主页选择一个实例");
      return;
    }
    const ok = await startLaunch(props.instanceId, { server: url });
    if (ok) toast.success("正在启动游戏并进入房间");
  };

  const copy = async (text: string, label: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label}已复制`);
    } catch {
      toast.error(`复制失败，请手动选中${label}`);
    }
  };

  const openProject = (event: MouseEvent): void => {
    if (!window.launcher?.openExternal) return;
    event.preventDefault();
    void window.launcher.openExternal(PROJECT_URL);
  };

  const phaseText = (): string => {
    if (busy() && !status()?.ready) return phase() === "missing" ? "正在下载联机组件…" : PHASE_TEXT.preparing!;
    return PHASE_TEXT[phase()] ?? (error() ? "联机组件不可用" : "正在检查联机组件…");
  };

  const stopLabel = (): string => {
    if (phase() === "host-ok") return "关闭房间";
    if (phase() === "guest-ok") return "离开房间";
    return "取消";
  };

  // Keep the last message so it can fade out while the slot collapses.
  const alertText = (): string => error() || status()?.message || "";
  const shownAlert = createMemo<string>((prev) => alertText() || prev, "");
  const pending = (): boolean =>
    Boolean(busy()) || (!status() && !error()) ||
    ["preparing", "host-scanning", "host-starting", "guest-connecting", "guest-starting"].includes(phase());

  return (
    <section class="lan-rooms fk-card" aria-label="陶瓦联机">
      <header class="lan-rooms__head">
        <div>
          <h2>Terracotta | 陶瓦联机</h2>
          <p class="lan-rooms__note">
            © burningtnt · AGPL-3.0 ·{" "}
            <a href={PROJECT_URL} target="_blank" rel="noreferrer" onClick={openProject}>github.com/burningtnt/Terracotta</a>
          </p>
        </div>
        <span class="lan-rooms__phase" data-phase={phase()} data-pending={pending() || undefined} role="status">
          <Show when={pending()}><Spinner size={12} /></Show>
          <Show when={phaseText()} keyed>{(text) => <span class="lan-rooms__phase-text">{text}</span>}</Show>
        </span>
      </header>

      <div class="d-fold lan-rooms__alert" data-open={alertText() ? "" : undefined} aria-hidden={!alertText() || undefined}>
        <div class="d-fold__inner">
          <p class="lan-rooms__error" role="alert"><AppIcon name="error" size={14} /><span>{shownAlert()}</span></p>
        </div>
      </div>

      <Show
        when={inSession()}
        fallback={
          <div class="lan-rooms__grid">
            <div class="lan-rooms__card">
              <h3><span class="lan-rooms__mark"><AppIcon name="home" size={14} /></span>我是房主</h3>
              <p>进入单人世界，按 Esc 选择“对局域网开放”。创建房间后，把房间码发给朋友。</p>
              <Button
                variant="primary"
                loading={busy() === "host"}
                disabled={Boolean(busy()) || phase() === "unsupported"}
                icon={<AppIcon name="public" size={16} />}
                onClick={() => void run("host", () => terracottaApi.host(player()))}
              >
                创建房间
              </Button>
            </div>
            <form class="lan-rooms__card" onSubmit={(event) => { event.preventDefault(); join(); }}>
              <h3><span class="lan-rooms__mark"><AppIcon name="group" size={14} /></span>我要加入</h3>
              <p>向房主索取房间码，粘贴到下方即可加入。</p>
              <div class="lan-rooms__join">
              <TextInput
                aria-label="房间码"
                fullWidth
                spellcheck={false}
                autocomplete="off"
                value={room()}
                onInput={(event) => setRoom(event.currentTarget.value)}
                placeholder="U/XXXX-XXXX-XXXX-XXXX"
              />
              <Button
                type="submit"
                variant="soft"
                loading={busy() === "join"}
                disabled={Boolean(busy()) || phase() === "unsupported"}
                icon={<AppIcon name="login" size={16} />}
              >
                加入房间
              </Button>
              </div>
            </form>
          </div>
        }
      >
        <div class="lan-rooms__card lan-rooms__session">
          <div class="lan-rooms__stage">
          <Switch fallback={<><h3>正在连接</h3><p>正在建立连接，通常需要十几秒。</p></>}>
            <Match when={phase() === "host-scanning"}>
              <h3>请在游戏里开放世界</h3>
              <p>进入单人世界，按 Esc，点击“对局域网开放”并创建局域网世界。检测到后会自动生成房间码。</p>
            </Match>
            <Match when={phase() === "host-ok" && status()?.room}>
              {(code) => (
                <>
                  <h3>把房间码发给朋友</h3>
                  <div class="lan-rooms__code">
                    <strong>{code()}</strong>
                    <Button size="sm" variant="primary" icon={<AppIcon name="content_copy" size={14} />} onClick={() => void copy(code(), "房间码")}>复制房间码</Button>
                  </div>
                  <p>联机期间请保持启动器和游戏世界开启。</p>
                </>
              )}
            </Match>
            <Match when={DIFFICULTY_TEXT[status()?.difficulty ?? ""]}>
              {(text) => <><h3>正在连接</h3><p>{text()}</p></>}
            </Match>
            <Match when={phase() === "guest-ok" && status()?.url}>
              {(url) => (
                <>
                  <h3>可以进入游戏了</h3>
                  <p>如果游戏已经打开，在“多人游戏”列表里双击陶瓦联机大厅，或直接连接下面的地址。</p>
                  <div class="lan-rooms__code">
                    <strong>{url()}</strong>
                    <Button size="sm" variant="soft" icon={<AppIcon name="content_copy" size={14} />} onClick={() => void copy(url(), "地址")}>复制地址</Button>
                  </div>
                </>
              )}
            </Match>
          </Switch>
          <Show when={pending()}>
            <div class="lan-rooms__progress" aria-hidden="true"><i /></div>
          </Show>
          </div>

          <Show when={(status()?.members.length ?? 0) > 0}>
            <ul class="lan-rooms__list" aria-label="房间成员">
              <For each={status()?.members}>
                {(member) => (
                  <li data-kind={member.kind}>
                    <span>{member.name}</span>
                    <small>{KIND_TEXT[member.kind] ?? "成员"}</small>
                  </li>
                )}
              </For>
            </ul>
          </Show>

          <div class="lan-rooms__actions">
            <Show when={phase() === "guest-ok"}>
              <Button variant="primary" icon={<AppIcon name="play_arrow" size={16} />} onClick={() => void enter()}>启动游戏并进入</Button>
            </Show>
            <Button variant="soft" loading={busy() === "idle"} onClick={() => void run("idle", () => terracottaApi.idle())}>
              {stopLabel()}
            </Button>
          </div>
        </div>
      </Show>
    </section>
  );
}
