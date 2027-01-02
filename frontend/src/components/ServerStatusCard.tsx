import { createEffect, createMemo, createSignal, For, onMount, Show, type JSX } from "solid-js";
import { animateSurface } from "../fluid/compositor";
import { motionAllows } from "../fluid/prefs";
import { AppIcon } from "../design-system/AppIcon";
import { Button, EmptyState, Spinner, TextInput, cx } from "../fabrickit";
import { serverApi } from "../api/launcherApi";
import { toolkitApi } from "../api/toolkitApi";
import type { ServerStatus } from "../api/types";
import { startLaunch } from "../lib/actions";
import { toastStore } from "../stores/toastStore";

const STORE_KEY = "flu.servers.v1";

interface ServerEntry {
  host: string;
  port: number;
  explicitPort: boolean;
}

function loadServers(): ServerEntry[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is { host: string; port: number; explicitPort?: boolean } =>
        typeof item === "object" && item !== null && typeof (item as ServerEntry).host === "string"
          && Number.isFinite((item as ServerEntry).port),
      )
      .map((item) => ({
        host: item.host,
        port: item.port,
        explicitPort: item.explicitPort === true || item.port !== 25565,
      }))
      .slice(0, 20);
  } catch {
    return [];
  }
}

function saveServers(servers: ServerEntry[]): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(servers));
  } catch {
    // ignore storage failures
  }
}

export function parseServerAddress(raw: string): ServerEntry | { error: string } {
  const value = raw.trim().replace(/^minecraft:\/\//i, "");
  if (value.length === 0) return { error: "请输入服务器地址" };
  const bracket = value.match(/^\[([^\]]+)\](?::(\d{1,5}))?$/);
  if (bracket) {
    const port = bracket[2] ? Number.parseInt(bracket[2], 10) : 25565;
    if (!Number.isFinite(port) || port <= 0 || port > 65535) return { error: "端口无效" };
    return { host: bracket[1]!, port, explicitPort: bracket[2] !== undefined };
  }
  const colon = value.lastIndexOf(":");
  const singleColon = colon > 0 && value.indexOf(":") === colon;
  if (!singleColon) {
    if (value.includes(":") || value.includes(" ")) return { error: "服务器地址无效" };
    return { host: value, port: 25565, explicitPort: false };
  }
  const host = value.slice(0, colon);
  const port = Number.parseInt(value.slice(colon + 1), 10);
  if (host.length === 0 || !Number.isFinite(port) || port <= 0 || port > 65535) return { error: "端口无效" };
  return { host, port, explicitPort: true };
}

function connectTarget(entry: ServerEntry): string {
  return entry.explicitPort ? `${entry.host}:${entry.port}` : entry.host;
}

export function ServerStatusCard(props: { instanceId?: string; focus?: string }): JSX.Element {
  const [servers, setServers] = createSignal<ServerEntry[]>(loadServers());
  const [statusBy, setStatusBy] = createSignal<Record<string, ServerStatus>>({});
  const [pinging, setPinging] = createSignal<Record<string, boolean>>({});
  const [hostInput, setHostInput] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);

  // Keep the last message so it stays readable while the slot collapses.
  const shownError = createMemo<string | null>((previous) => error() ?? previous, null);
  const [brokenIcons, setBrokenIcons] = createSignal<Record<string, boolean>>({});

  let section: HTMLElement | undefined;
  const focused = (entry: ServerEntry): boolean => Boolean(props.focus) && connectTarget(entry).toLowerCase().includes(props.focus!.toLowerCase());
  createEffect(() => {
    const target = props.focus;
    if (!target) return;
    if (!loadServers().some(focused)) setHostInput(target);
    queueMicrotask(() => section?.scrollIntoView?.({ block: "start", behavior: motionAllows() ? "smooth" : "auto" }));
  });

  const keyOf = (entry: ServerEntry): string => `${entry.host}:${entry.port}`;

  const ping = async (entry: ServerEntry): Promise<void> => {
    const key = keyOf(entry);
    if (pinging()[key]) return;
    setPinging((prev) => ({ ...prev, [key]: true }));
    try {
      const status = await serverApi.status(entry.host, entry.explicitPort ? entry.port : undefined);
      setStatusBy((prev) => ({ ...prev, [key]: status }));
    } catch {
      setError("无法查询服务器状态，请检查后端服务。");
    } finally {
      setPinging((prev) => ({ ...prev, [key]: false }));
    }
  };

  const pingAll = async (): Promise<void> => {
    setError(null);
    await Promise.allSettled(servers().map((entry) => ping(entry)));
  };

  onMount(() => {
    void toolkitApi.run("servers.list").then((result) => {
      const remote = Array.isArray(result.data) ? result.data as Array<{ address: string }> : [];
      if (servers().length === 0 && remote.length > 0) {
        const parsed = remote
          .map((item) => parseServerAddress(item.address))
          .filter((item): item is ServerEntry => !("error" in item));
        if (parsed.length > 0) {
          setServers(parsed);
          saveServers(parsed);
        }
      }
    }).catch(() => undefined).finally(() => {
      if (servers().length > 0) void pingAll();
    });
  });

  const addServer = (): void => {
    const parsed = parseServerAddress(hostInput());
    if ("error" in parsed) {
      setError(parsed.error);
      return;
    }
    if (servers().some((item) => keyOf(item) === keyOf(parsed))) {
      setError("该服务器已在列表中");
      return;
    }
    const next = [...servers(), parsed];
    setServers(next);
    saveServers(next);
    void toolkitApi.run("servers.save", { name: parsed.host, address: connectTarget(parsed) }).catch(() => undefined);
    setHostInput("");
    setError(null);
    void ping(parsed);
  };

  const anyPinging = () => Object.values(pinging()).some(Boolean);

  const leaveThenRemove = (entry: ServerEntry, row: HTMLElement | null): void => {
    if (row?.hasAttribute("data-leaving")) return;
    const animation = row ? animateSurface(row, { opacity: 1 }, { opacity: 0 }, "glide", 160, 0, "forwards") : undefined;
    if (!row || !animation) {
      removeServer(entry);
      return;
    }
    row.setAttribute("data-leaving", "");
    const done = () => removeServer(entry);
    animation.finished.then(done, done);
  };

  const removeServer = (entry: ServerEntry): void => {
    const next = servers().filter((item) => keyOf(item) !== keyOf(entry));
    setServers(next);
    saveServers(next);
    const key = keyOf(entry);
    setStatusBy((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const quickConnect = async (entry: ServerEntry): Promise<void> => {
    if (!props.instanceId) {
      toastStore.getState().push("先选择一个实例再连接服务器", "warning");
      return;
    }
    const ok = await startLaunch(props.instanceId, { server: connectTarget(entry) });
    if (ok) toastStore.getState().push(`正在启动并连接 ${connectTarget(entry)}`, "success");
  };

  return (
    <section ref={section} class="fk-card home-servers" aria-labelledby="home-servers-title">
      <header class="home-recent__head">
        <div>
          <h2 id="home-servers-title">服务器状态</h2>
          <p>查询多人服务器的在线状态、延迟与版本</p>
        </div>
        <Button variant="link" class={cx("home-servers__refresh", anyPinging() && "is-pinging")} disabled={servers().length === 0} icon={<AppIcon name="refresh" size={13} />} onClick={() => void pingAll()}>
          全部刷新
        </Button>
      </header>
      <div class="home-servers__add">
        <TextInput
          label="服务器地址"
          placeholder="例如 mc.example.com 或 mc.example.com:25565"
          value={hostInput()}
          onInput={(event) => { setHostInput(event.currentTarget.value); setError(null); }}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Enter") addServer();
          }}
        />
        <Button variant="primary" icon={<AppIcon name="add" size={15} />} onClick={addServer}>
          添加
        </Button>
      </div>
      <div class="d-fold home-servers__alert" data-open={error() ? "" : undefined} aria-hidden={!error() || undefined}>
        <div class="d-fold__inner">
          <Show when={shownError()}>
            <p class="home-servers__error" role={error() ? "alert" : undefined}>{shownError()}</p>
          </Show>
        </div>
      </div>
      <Show
        when={servers().length > 0}
        fallback={
          <EmptyState
            compact
            icon={<AppIcon name="public" size={18} />}
            title="还没有添加服务器"
            description="输入服务器地址查询在线玩家、延迟与版本。数据保存在本机。"
          />
        }
      >
        <ul class="home-servers__list">
          <For each={servers()}>
            {(entry) => {
              const key = keyOf(entry);
              return (
                <li class="home-servers__row" data-focused={focused(entry) ? "" : undefined} data-pinging={pinging()[key] ? "" : undefined} aria-busy={Boolean(pinging()[key])}>
                  <div class="home-servers__main">
                    <div class="home-servers__identity">
                      <Show when={brokenIcons()[statusBy()[key]?.favicon ?? ""] ? null : statusBy()[key]?.favicon} fallback={<span class="home-servers__icon home-servers__icon--empty" aria-hidden="true" />}>
                        {(favicon) => <img class="home-servers__icon" src={favicon()} alt="" onError={() => { const src = favicon(); setBrokenIcons((prev) => ({ ...prev, [src]: true })); }} />}
                      </Show>
                      <div class="home-servers__copy">
                        <span class="home-servers__addr" title={connectTarget(entry)}>{entry.explicitPort ? key : entry.host}</span>
                        <Show when={statusBy()[key]}
                          fallback={<span class="home-servers__muted" data-loading={pinging()[key] ? "" : undefined}><Show when={pinging()[key]} fallback="未查询"><Spinner size={11} />查询中…</Show></span>}
                        >
                          {(status) => (
                            <span class={cx("home-servers__state", status().online ? "is-online" : "is-offline")}>
                              <Show when={status().online}
                                fallback={<span>{status().error || "离线"}</span>}
                              >
                                <span>
                                  {`${status().playersOnline ?? "?"}/${status().playersMax ?? "?"}`}
                                  <Show when={status().latencyMs !== null}> · {status().latencyMs}ms</Show>
                                  <Show when={status().versionName}> · {status().versionName}</Show>
                                </span>
                              </Show>
                            </span>
                          )}
                        </Show>
                        <Show when={statusBy()[key]?.online && statusBy()[key]?.motd}>
                          <span class="home-servers__motd" title={statusBy()[key]?.motd ?? undefined}>{statusBy()[key]?.motd}</span>
                        </Show>
                      </div>
                    </div>
                  </div>
                  <div class="home-servers__actions">
                    <Show when={props.instanceId}>
                      <Button variant="soft" size="sm" icon={<AppIcon name="play_arrow" size={13} />} onClick={() => void quickConnect(entry)}>
                        连接
                      </Button>
                    </Show>
                    <Button variant="ghost" size="sm" class={cx("home-servers__refresh", pinging()[key] && "is-pinging")} icon={<AppIcon name="refresh" size={13} />} onClick={() => void ping(entry)}>
                      刷新
                    </Button>
                    <Button variant="ghost" size="sm" icon={<AppIcon name="delete" size={13} />} onClick={(event: MouseEvent) => leaveThenRemove(entry, (event.currentTarget as HTMLElement).closest("li"))}>
                      移除
                    </Button>
                  </div>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </section>
  );
}
