import { createSignal, For, Show, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { Button, EmptyState, TextInput, cx } from "../fabrickit";
import { serverApi } from "../api/launcherApi";
import type { ServerStatus } from "../api/types";
import { startLaunch } from "../lib/actions";
import { toastStore } from "../stores/toastStore";

const STORE_KEY = "flu.servers.v1";

interface ServerEntry {
  host: string;
  port: number;
}

function loadServers(): ServerEntry[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ServerEntry =>
        typeof item === "object" && item !== null && typeof (item as ServerEntry).host === "string"
          && Number.isFinite((item as ServerEntry).port),
      )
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

export function ServerStatusCard(props: { instanceId?: string }): JSX.Element {
  const [servers, setServers] = createSignal<ServerEntry[]>(loadServers());
  const [statusBy, setStatusBy] = createSignal<Record<string, ServerStatus>>({});
  const [pinging, setPinging] = createSignal<Record<string, boolean>>({});
  const [hostInput, setHostInput] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);

  const keyOf = (entry: ServerEntry): string => `${entry.host}:${entry.port}`;

  const ping = async (entry: ServerEntry): Promise<void> => {
    const key = keyOf(entry);
    setPinging((prev) => ({ ...prev, [key]: true }));
    try {
      const status = await serverApi.status(entry.host, entry.port);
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

  const addServer = (): void => {
    const raw = hostInput().trim();
    if (raw.length === 0) return;
    let host = raw;
    let port = 25565;
    const colon = raw.lastIndexOf(":");
    if (colon > 0) {
      host = raw.slice(0, colon);
      const portRaw = Number.parseInt(raw.slice(colon + 1), 10);
      if (!Number.isFinite(portRaw) || portRaw <= 0 || portRaw > 65535) {
        setError("端口无效");
        return;
      }
      port = portRaw;
    }
    const entry: ServerEntry = { host, port };
    if (servers().some((item) => keyOf(item) === keyOf(entry))) {
      setError("该服务器已在列表中");
      return;
    }
    const next = [...servers(), entry];
    setServers(next);
    saveServers(next);
    setHostInput("");
    setError(null);
    void ping(entry);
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
      toastStore.getState().push("先选择一个 1.20+ 实例再快速连接", "warning");
      return;
    }
    const ok = await startLaunch(props.instanceId, { server: keyOf(entry) });
    if (ok) toastStore.getState().push(`正在启动并连接 ${keyOf(entry)}`, "success");
  };

  return (
    <section class="fk-card home-servers" aria-labelledby="home-servers-title">
      <header class="home-recent__head">
        <div>
          <h2 id="home-servers-title">服务器状态</h2>
          <p>查询多人服务器的在线状态与延迟</p>
        </div>
        <Button variant="link" icon={<AppIcon name="refresh" size={13} />} onClick={() => void pingAll()}>
          全部刷新
        </Button>
      </header>
      <div class="home-servers__add">
        <TextInput
          label="服务器地址"
          placeholder="例如 mc.example.com 或 mc.example.com:25565"
          value={hostInput()}
          onInput={(event) => setHostInput(event.currentTarget.value)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Enter") addServer();
          }}
        />
        <Button variant="primary" icon={<AppIcon name="add" size={15} />} onClick={addServer}>
          添加
        </Button>
      </div>
      <Show when={error()}>
        <p class="home-servers__error" role="alert">{error()}</p>
      </Show>
      <Show
        when={servers().length > 0}
        fallback={
          <EmptyState
            compact
            icon={<AppIcon name="lan" size={22} />}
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
                <li class="home-servers__row">
                  <div class="home-servers__main">
                    <span class="home-servers__addr">{key}</span>
                    <Show when={statusBy()[key]}
                      fallback={<span class="home-servers__muted">{pinging()[key] ? "查询中…" : "未查询"}</span>}
                    >
                      {(status) => (
                        <span class={cx("home-servers__state", status().online ? "is-online" : "is-offline")}>
                          <Show when={status().online}
                            fallback={<span>离线</span>}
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
                  </div>
                  <div class="home-servers__actions">
                    <Show when={statusBy()[key]?.online && props.instanceId}>
                      <Button variant="primary" size="sm" icon={<AppIcon name="play_arrow" size={13} />} onClick={() => void quickConnect(entry)}>
                        连接
                      </Button>
                    </Show>
                    <Button variant="ghost" size="sm" icon={<AppIcon name="refresh" size={13} />} onClick={() => void ping(entry)}>
                      刷新
                    </Button>
                    <Button variant="ghost" size="sm" icon={<AppIcon name="delete" size={13} />} onClick={() => removeServer(entry)}>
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
