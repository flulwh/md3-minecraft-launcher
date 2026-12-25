import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import {
  Avatar, Badge, Button, Card, EmptyState, ErrorState, FieldValue, ProgressBar,
  SectionTitle, Select, Skeleton, Tip, cx,
} from "../fabrickit";
import { AccountChip } from "../components/AccountChip";
import { CreateInstanceDialog } from "../components/CreateInstanceDialog";
import { InstanceCover } from "../components/InstanceCover";
import { LaunchButton } from "../components/LaunchButton";
import { ServerStatusCard } from "../components/ServerStatusCard";
import { useAccounts, useDownloads, useHistorySessions, useInstances } from "../hooks/queries";
import { fmtBytes, fmtRelative, fmtSpeed, loaderLabel } from "../lib/format";
import { downloadStore } from "../stores/downloadStore";
import { launchStore } from "../stores/launchStore";
import { uiStore } from "../stores/uiStore";

const LOADER_TONE: Record<string, "accent" | "warning" | "success" | "neutral"> = {
  fabric: "accent",
  forge: "warning",
  neoforge: "warning",
  quilt: "accent",
  vanilla: "neutral",
};

export function HomePage(): JSX.Element {
  const navigate = useNavigate();
  const instances = useInstances();
  const accounts = useAccounts();
  const downloads = useDownloads();
  const history = useHistorySessions(50);
  const [createOpen, setCreateOpen] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const launchStates = launchStore((state) => state.byInstance);
  const overrides = downloadStore((state) => state.overrides);
  const currentAccountId = uiStore((state) => state.currentAccountId);

  const lastPlayedByInstance = createMemo(() => {
    const map = new Map<string, string>();
    for (const session of history.data?.sessions ?? []) {
      if (!map.has(session.instanceId)) map.set(session.instanceId, session.startedAt);
    }
    return map;
  });

  const current = createMemo(() => {
    const list = instances.data ?? [];
    const states = launchStates();
    const selected = selectedId();
    const lastPlayed = lastPlayedByInstance();
    return list.find((instance) => instance.id === selected)
      ?? list.find((instance) => ["running", "launching", "preparing", "downloading"].includes(states[instance.id]?.phase ?? ""))
      ?? list.find((instance) => instance.id === [...lastPlayed.keys()][0])
      ?? list[0]
      ?? null;
  });

  const recent = createMemo(() => {
    const lastPlayed = lastPlayedByInstance();
    const cur = current();
    return [...(instances.data ?? [])]
      .sort((a, b) => (lastPlayed.get(b.id) ?? b.createdAt).localeCompare(lastPlayed.get(a.id) ?? a.createdAt))
      .filter((instance) => instance.id !== cur?.id)
      .slice(0, 4);
  });

  const accountFor = (preferredId: string | null) => {
    const list = accounts.data ?? [];
    return list.find((item) => item.id === preferredId)
      ?? list.find((item) => item.id === currentAccountId())
      ?? list.find((item) => item.type === "yggdrasil")
      ?? list[0]
      ?? null;
  };

  const activeTasks = createMemo(() =>
    Object.values(overrides()).filter((task) => task.status === "downloading" || task.status === "pending"),
  );
  const topTask = createMemo(() =>
    [...activeTasks()].sort((a, b) => b.progressPct - a.progressPct)[0],
  );
  const totalSpeed = createMemo(() => activeTasks().reduce((sum, task) => sum + task.speedBps, 0));
  const instanceCount = createMemo(() => instances.data?.length ?? 0);
  const runningCount = createMemo(() =>
    Object.values(launchStates()).filter((state) => state.phase === "running").length,
  );

  const instanceOptions = createMemo(() =>
    (instances.data ?? []).map((instance) => ({
      value: instance.id,
      label: instance.name,
      description: `Minecraft ${instance.minecraftVersion} · ${loaderLabel(instance.loader)}`,
    })),
  );

  return (
    <div class="fk-page fk-page--wide home">
      <section class="home-hero" aria-labelledby="home-hero-title">
        <div
          class="home-hero__art"
          aria-hidden="true"
          style={{ "background-image": `url("${import.meta.env.BASE_URL}images/flu-world.jpg")` }}
        />
        <div class="home-hero__veil" aria-hidden="true" />
        <div class="flu-hero__margin" aria-hidden="true">
          <span>ISSUE {new Date().getFullYear()} — FLU FIELD NOTES</span>
          <strong>{String(instanceCount()).padStart(2, "0")}</strong>
        </div>
        <div class="home-hero__grid">
          <div class="home-hero__lead">
            <div class="fk-eyebrow">FLU · MINECRAFT JAVA EDITION</div>
            <h1 id="home-hero-title" class="home-hero__title">开始游戏</h1>
            <p class="home-hero__sub">
              你的世界、账户与游戏文件都在这里。选一个实例，按下启动。
            </p>
            <div class="home-hero__facts">
              <span><strong>{instanceCount()}</strong> 个实例</span>
              <span class="home-hero__dot" aria-hidden="true" />
              <span><strong>{runningCount()}</strong> 个运行中</span>
              <span class="home-hero__dot" aria-hidden="true" />
              <span>{accounts.data?.[0] ? `${accounts.data.length} 个账户` : "尚未添加账户"}</span>
            </div>
            <div class="home-hero__actions">
              <Button
                variant="ghost"
                data-magnetic
                icon={<AppIcon name="add" size={15} />}
                onClick={() => setCreateOpen(true)}
              >
                新建实例
              </Button>
              <Button
                href="/marketplace"
                variant="link"
                data-magnetic
                trailing={<AppIcon name="arrow_forward" size={14} />}
              >
                浏览内容市场
              </Button>
            </div>
          </div>

          <div class="home-deck" data-tilt data-reveal>
            <Show
              when={!instances.isLoading}
              fallback={
                <div class="home-deck__loading">
                  <Skeleton width={62} height={62} radius={18} />
                  <div class="home-deck__loading-lines">
                    <Skeleton height={18} width="58%" />
                    <Skeleton height={11} width="38%" />
                  </div>
                  <Skeleton height={42} />
                </div>
              }
            >
              <Show
                when={!instances.isError}
                fallback={
                  <ErrorState
                    error={instances.error}
                    title="无法连接启动器服务"
                    onRetry={() => void instances.refetch()}
                  />
                }
              >
                <Show
                  when={current()}
                  fallback={
                    <EmptyState
                      compact
                      icon={<AppIcon name="widgets" size={24} />}
                      title="还没有实例"
                      description="创建一个实例，选择 Minecraft 版本与加载器即可开始。"
                      action={
                        <Button variant="primary" icon={<AppIcon name="add" size={15} />} onClick={() => setCreateOpen(true)}>
                          创建第一个实例
                        </Button>
                      }
                    />
                  }
                >
                  {(instance) => (
                    <>
                      <div class="home-deck__head">
                        <InstanceCover
                          size="lg"
                          name={instance().name}
                          loader={instance().loader}
                        />
                        <div class="home-deck__identity">
                          <label class="home-deck__label">当前实例</label>
                          <Select
                            class="home-deck__select"
                            options={instanceOptions()}
                            value={instance().id}
                            onChange={(value) => setSelectedId(value)}
                            ariaLabel="选择要启动的实例"
                            size="sm"
                          />
                          <div class="home-deck__meta-line">
                            <span>Minecraft {instance().minecraftVersion}</span>
                            <Badge size="sm" tone={LOADER_TONE[instance().loader] ?? "neutral"}>
                              {loaderLabel(instance().loader)}
                              {instance().loaderVersion ? ` ${instance().loaderVersion}` : ""}
                            </Badge>
                          </div>
                        </div>
                      </div>

                      <div class="home-deck__stats">
                        <FieldValue label="上次游玩" value={fmtRelative(lastPlayedByInstance().get(instance().id))} />
                        <FieldValue label="分配内存" value={fmtBytes(instance().memoryMaxMb * 1024 * 1024)} />
                        <FieldValue
                          label="启动账户"
                          value={
                            accountFor(instance().preferredAccountId) ? (
                              <span class="home-deck__account">
                                <Avatar name={accountFor(instance().preferredAccountId)!.username} size="sm" tone="skin" />
                                {accountFor(instance().preferredAccountId)!.username}
                              </span>
                            ) : (
                              <span class="home-deck__muted">未选择</span>
                            )
                          }
                        />
                      </div>

                      <div class="home-deck__actions">
                        <LaunchButton instanceId={instance().id} size="large" />
                        <Tip label="打开实例设置">
                          <A class="fk-icon-btn" href={`/instances/${instance().id}?tab=settings`} aria-label="打开实例设置">
                            <AppIcon name="tune" size={17} />
                          </A>
                        </Tip>
                      </div>
                      <Show when={instance().status !== "READY"}>
                        <div class="home-deck__notice">
                          <AppIcon name="info" size={14} />
                          该实例尚未安装完成，启动前会自动补齐文件。
                        </div>
                      </Show>
                    </>
                  )}
                </Show>
              </Show>
            </Show>
          </div>
        </div>
      </section>

      <ServerStatusCard instanceId={current()?.id} />

      <div class="home-grid">
        <section class="fk-card home-recent" aria-labelledby="home-recent-title" data-reveal>
          <header class="home-recent__head">
            <div>
              <h2 id="home-recent-title">最近使用</h2>
              <p>按上次游玩时间排序</p>
            </div>
            <Button href="/instances" variant="link" trailing={<AppIcon name="arrow_forward" size={13} />}>
              全部实例
            </Button>
          </header>

          <Show
            when={!instances.isLoading}
            fallback={
              <div class="home-recent__skeleton">
                <For each={[1, 2, 3]}>{(n) => (
                  <div class="home-row" aria-hidden="true">
                    <Skeleton width={38} height={38} radius={11} />
                    <div class="home-row__lines"><Skeleton height={12} width={`${52 + n * 9}%`} /><Skeleton height={9} width="34%" /></div>
                  </div>
                )}</For>
              </div>
            }
          >
            <Show
              when={recent().length > 0}
              fallback={
                <EmptyState
                  compact
                  icon={<AppIcon name="schedule" size={22} />}
                  title={current() ? "没有其他最近使用的实例" : "创建实例后会显示在这里"}
                  description={current() ? "启动或打开另一个实例后，它会出现在这里。" : undefined}
                />
              }
            >
              <div class="home-recent__list">
                <For each={recent()}>
                  {(instance) => {
                    const phase = () => launchStates()[instance.id]?.phase ?? "idle";
                    return (
                      <A class="home-row" href={`/instances/${instance.id}`}>
                        <InstanceCover size="sm" name={instance.name} loader={instance.loader} />
                        <div class="home-row__body">
                          <span class="home-row__name">{instance.name}</span>
                          <span class="home-row__meta">
                            Minecraft {instance.minecraftVersion} · {loaderLabel(instance.loader)}
                          </span>
                        </div>
                        <Show when={phase() === "running"}>
                          <Badge size="sm" tone="success" dot busy>运行中</Badge>
                        </Show>
                        <span class="home-row__time">{fmtRelative(lastPlayedByInstance().get(instance.id))}</span>
                        <AppIcon name="chevron_right" size={16} class="home-row__chevron" />
                      </A>
                    );
                  }}
                </For>
              </div>
            </Show>
          </Show>
        </section>

        <aside class="home-side" data-reveal>
          <section class="fk-card home-transfer" aria-labelledby="home-transfer-title">
            <header class="home-card-head">
              <div class="home-card-head__icon"><AppIcon name="downloading" size={17} /></div>
              <div>
                <h2 id="home-transfer-title">下载</h2>
                <p>{activeTasks().length > 0 ? `${activeTasks().length} 个任务正在进行` : "没有进行中的任务"}</p>
              </div>
              <Button href="/downloads" variant="link" class="home-card-head__link">查看</Button>
            </header>
            <Show
              when={topTask()}
              fallback={
                <div class="home-transfer__idle">
                  <span class="home-transfer__line" aria-hidden="true" />
                  <p>{downloads.isError ? "无法获取下载状态" : downloads.data ? "游戏文件已就绪，无需下载" : "正在读取下载状态…"}</p>
                </div>
              }
            >
              {(task) => (
                <div class="home-transfer__task">
                  <div class="home-transfer__meta">
                    <span class="home-transfer__name">{task().kind === "asset" ? "资源文件" : task().kind === "library" ? "组件库" : task().kind === "client" ? "游戏本体" : task().kind}</span>
                    <span class="home-transfer__pct">{task().progressPct.toFixed(0)}%</span>
                  </div>
                  <ProgressBar value={task().progressPct} tone="accent" size="sm" />
                  <div class="home-transfer__foot">
                    <span>{fmtBytes(task().receivedBytes)} / {fmtBytes(task().totalBytes ?? 0)}</span>
                    <Show when={totalSpeed() > 0}><strong>{fmtSpeed(totalSpeed())}</strong></Show>
                  </div>
                </div>
              )}
            </Show>
          </section>

          <section class="fk-card home-quick" aria-labelledby="home-quick-title">
            <h2 id="home-quick-title" class="home-quick__title">快捷操作</h2>
            <div class="home-quick__list">
              <button type="button" class="home-quick__item" onClick={() => setCreateOpen(true)}>
                <span class="home-quick__icon"><AppIcon name="add" size={17} /></span>
                <span><strong>新建实例</strong><small>选择版本与加载器</small></span>
                <AppIcon name="chevron_right" size={15} />
              </button>
              <A class="home-quick__item" href="/marketplace">
                <span class="home-quick__icon"><AppIcon name="explore" size={17} /></span>
                <span><strong>内容市场</strong><small>Mod、整合包、资源包、光影、数据包与存档</small></span>
                <AppIcon name="chevron_right" size={15} />
              </A>
              <A class="home-quick__item" href="/studio">
                <span class="home-quick__icon"><AppIcon name="auto_fix" size={17} /></span>
                <span><strong>工作室</strong><small>集合、统计与诊断工具</small></span>
                <AppIcon name="chevron_right" size={15} />
              </A>
              <A class="home-quick__item" href="/studio?tab=tools">
                <span class="home-quick__icon"><AppIcon name="fact_check" size={17} /></span>
                <span><strong>崩溃分析</strong><small>日志匹配与修复建议</small></span>
                <AppIcon name="chevron_right" size={15} />
              </A>
              <A class="home-quick__item" href="/accounts">
                <span class="home-quick__icon"><AppIcon name="account_circle" size={17} /></span>
                <span><strong>管理账户</strong><small>在线与离线身份</small></span>
                <AppIcon name="chevron_right" size={15} />
              </A>
            </div>
          </section>
        </aside>
      </div>

      <CreateInstanceDialog
        open={createOpen()}
        onClose={() => setCreateOpen(false)}
        onCreated={(id: string) => navigate(`/instances/${id}`)}
      />
    </div>
  );
}
