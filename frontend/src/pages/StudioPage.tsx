import { NAV_NAMES } from "../lib/navNames";
import { For, Index, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { usePageActive, usePageSearchParams } from "../layout/KeepAlivePages";
import type { Collection, JvmPreset } from "../stores/workspaceStore";
import {
  ACCENTS,
  COLLECTION_COLORS,
  GARBAGE_COLLECTORS,
  workspaceStore,
} from "../stores/workspaceStore";
import type { InstanceDto } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { StudioTools } from "../components/studio/StudioTools";
import { retained } from "../components/studio/presence";
import {
  useDownloads,
  useHistorySessions,
  useInstances,
  useLiveSessions,
  useUpdateInstance,
} from "../hooks/queries";
import { fmtBytes, fmtDateTime, fmtRelative, loaderLabel } from "../lib/format";
import {
  buildJvmArgs,
  copyText,
  downloadText,
  fmtDuration,
  fmtTimer,
  playtimeStats,
  sessionDuration,
} from "../lib/toolkit";
import { stopSession } from "../lib/actions";
import { toast } from "../stores/toastStore";
import {
  Badge,
  Button,
  Checkbox,
  Confirm,
  Dialog,
  EmptyState,
  IconButton,
  PageHeader,
  ProgressBar,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Tabs,
  TextArea,
  TextInput,
  Tip,
  type TabItem,
} from "../fabrickit";

type StudioTab = "overview" | "collections" | "insights" | "tools" | "presets";

const TABS: TabItem<StudioTab>[] = [
  { value: "overview", label: "概览", icon: <AppIcon name="space_dashboard" size={15} /> },
  { value: "collections", label: "集合", icon: <AppIcon name="collections" size={15} /> },
  { value: "insights", label: NAV_NAMES.insights, icon: <AppIcon name="schedule" size={15} /> },
  { value: "tools", label: NAV_NAMES.tools, icon: <AppIcon name="toolbox" size={15} /> },
  { value: "presets", label: "JVM 预设", icon: <AppIcon name="memory" size={15} /> },
];

const TYPE_LABELS: Record<string, string> = { mod: "Mod", modpack: "整合包", resourcepack: "资源包", shader: "光影包", world: "地图", datapack: "数据包" };

function RowsSkeleton(props: { rows?: number }) {
  return (
    <div class="studio-rows-skeleton" aria-hidden="true">
      <For each={Array.from({ length: props.rows ?? 3 })}>
        {(_, index) => <Skeleton width={`${88 - (index() % 3) * 16}%`} height={12} radius="var(--c-r-xs)" />}
      </For>
    </div>
  );
}

function parseTab(value: string | undefined): StudioTab {
  return value === "collections" || value === "insights" || value === "tools" || value === "presets" ? value : "overview";
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return date.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

export function StudioPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = usePageSearchParams<{ tab?: string }>();
  const pageActive = usePageActive();
  const instances = useInstances();
  const history = useHistorySessions(100);
  const live = useLiveSessions();
  const downloads = useDownloads();
  const tab = (): StudioTab => parseTab(searchParams.tab as string | undefined);
  const [now, setNow] = createSignal(Date.now());
  const collections = workspaceStore((state) => state.collections);
  const notes = workspaceStore((state) => state.notes);
  const recent = workspaceStore((state) => state.recentInstances);
  const marketFavorites = workspaceStore((state) => state.marketFavorites);

  createEffect(() => {
    if (!pageActive()) return;
    setNow(Date.now());
    // Only a live session needs a per-second clock; otherwise lists would rebuild every second.
    const timer = window.setInterval(() => setNow(Date.now()), activeSessions().length > 0 ? 1000 : 60_000);
    onCleanup(() => window.clearInterval(timer));
  });

  const changeTab = (next: StudioTab): void => {
    setSearchParams({ tab: next === "overview" ? undefined : next }, { replace: true });
  };

  const instanceById = createMemo(() => new Map((instances.data ?? []).map((instance) => [instance.id, instance])));
  const activeSessions = createMemo(() =>
    (live.data?.sessions ?? []).filter((session) => ["starting", "running", "stopping"].includes(session.status)),
  );
  const stats = createMemo(() =>
    playtimeStats(
      history.data?.sessions ?? [],
      live.data?.sessions ?? [],
      now(),
      14,
    ),
  );
  const failedDownloads = createMemo(() => (downloads.data?.tasks ?? []).filter((task) => task.status === "failed").length);
  const recentList = createMemo(() => {
    const list: InstanceDto[] = [];
    for (const id of recent()) {
      const instance = instanceById().get(id);
      if (instance) list.push(instance);
    }
    if (list.length === 0) list.push(...(instances.data ?? []).slice(0, 4));
    return list.slice(0, 5);
  });

  const exportWorkspace = (): void => {
    downloadText("flu-workspace.json", workspaceStore.getState().exportWorkspace(), "application/json");
    toast.success("工作区已导出");
  };

  return (
    <div class="fabric-page page page--studio">
      <PageHeader
        title={NAV_NAMES.studio}
        description="用集合组织实例、回看游玩时长，并在本地运行诊断、清单与 JVM 工具。"
        meta={
          <span class="page-meta">
            <strong>{(instances.data ?? []).length}</strong> 个实例
            <span class="home-hero__dot" />
            <strong>{collections().length}</strong> 个集合
            <span class="home-hero__dot" />
            <strong>{fmtDuration(stats().totalMs)}</strong> 累计游玩
          </span>
        }
        actions={
          <>
            <Button variant="ghost" icon={<AppIcon name="backup" size={16} />} onClick={exportWorkspace}>
              导出工作区
            </Button>
            <Button variant="primary" icon={<AppIcon name="add" size={16} />} onClick={() => navigate("/instances?new=1")}>
              新建实例
            </Button>
          </>
        }
      />

      <Tabs class="studio-tabs" variant="pill" items={TABS} value={tab()} onChange={changeTab} ariaLabel="工作室分区" />

      <Show when={instances.isLoading}>
        <div class="studio-skeleton" aria-busy="true" aria-label="正在载入工作室">
          <Skeleton width="100%" height={76} radius="var(--c-r)" />
          <div class="studio-skeleton__grid">
            <For each={[0, 1]}>
              {() => (
                <div class="fk-card studio-skeleton__card">
                  <Skeleton width="36%" height={16} radius="var(--c-r-xs)" />
                  <RowsSkeleton />
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>

      <Show when={!instances.isLoading}>
        <Show when={tab() === "overview"}>
          <OverviewTab
            instances={instances.data ?? []}
            activeSessions={activeSessions()}
            stats={stats()}
            recentList={recentList()}
            collections={collections()}
            marketFavorites={marketFavorites()}
            notesCount={Object.keys(notes()).length}
            failedDownloads={failedDownloads()}
            now={now()}
            navigate={navigate}
            changeTab={changeTab}
          />
        </Show>

        <Show when={tab() === "collections"}>
          <CollectionsTab instances={instances.data ?? []} collections={collections()} navigate={navigate} />
        </Show>

        <Show when={tab() === "insights"}>
          <InsightsTab
            instances={instances.data ?? []}
            history={history.data?.sessions ?? []}
            live={live.data?.sessions ?? []}
            now={now()}
            loading={history.isLoading}
          />
        </Show>

        <Show when={tab() === "tools"}>
          <StudioTools instances={instances.data ?? []} />
        </Show>

        <Show when={tab() === "presets"}>
          <PresetsTab instances={instances.data ?? []} />
        </Show>
      </Show>
    </div>
  );
}

function OverviewTab(props: {
  instances: InstanceDto[];
  activeSessions: import("../api/types").LiveSession[];
  stats: ReturnType<typeof playtimeStats>;
  recentList: InstanceDto[];
  collections: Collection[];
  marketFavorites: import("../api/types").MarketItemSummary[];
  notesCount: number;
  failedDownloads: number;
  now: number;
  navigate: (path: string) => void;
  changeTab: (tab: StudioTab) => void;
}) {
  const nameOf = (id: string): string => props.instances.find((instance) => instance.id === id)?.name ?? "实例";
  const healthTips = createMemo(() => {
    const tips: Array<{ icon: string; text: string; action?: () => void; actionLabel?: string }> = [];
    if (props.collections.length === 0) {
      tips.push({ icon: "collections", text: "还没有集合。把常玩的整合包放在一起，可从实例页一键筛选。", action: () => props.changeTab("collections"), actionLabel: "创建集合" });
    }
    if (props.notesCount === 0) {
      tips.push({ icon: "notebook", text: "给实例补充备注，记录版本变更、服务器地址或待办。", action: () => props.navigate("/instances"), actionLabel: "打开实例" });
    }
    if (props.failedDownloads > 0) {
      tips.push({ icon: "error", text: `有 ${props.failedDownloads} 个下载任务失败，可在下载任务页重试。`, action: () => props.navigate("/downloads"), actionLabel: "打开下载任务" });
    }
    if (props.instances.some((instance) => instance.memoryMaxMb > 10240)) {
      tips.push({ icon: "memory", text: "有实例分配了超过 10 GB 内存，建议用内存估算器复核。", action: () => props.changeTab("tools"), actionLabel: "打开工具" });
    }
    if (tips.length === 0) {
      tips.push({ icon: "check_circle", text: "工作区状态良好。可以试试市场收藏或给实例打分。", action: () => props.navigate("/marketplace"), actionLabel: "逛逛市场" });
    }
    return tips;
  });

  return (
    <div class="studio-overview">
      <dl class="studio-stats">
        <div><dt>实例</dt><dd>{props.instances.length}</dd><span>{props.instances.filter((instance) => instance.status === "READY").length} 个就绪</span></div>
        <div><dt>游玩时长</dt><dd>{fmtDuration(props.stats.totalMs)}</dd><span>近 14 天 {props.stats.sessions} 次会话</span></div>
        <div><dt>平均会话</dt><dd>{fmtDuration(props.stats.averageMs)}</dd><span>最长 {fmtDuration(props.stats.longestMs)}</span></div>
        <div><dt>市场收藏</dt><dd>{props.marketFavorites.length}</dd><span>{props.collections.length} 个集合</span></div>
      </dl>

      <div class="studio-overview__grid">
        <div class="studio-overview__col">
        <section class="fk-card studio-card studio-sessions" aria-label="正在运行">
          <header class="studio-card__head">
            <div><span class="studio-card__icon"><AppIcon name="sports_esports" size={16} /></span><h2>正在运行</h2></div>
            <Badge size="sm" tone={props.activeSessions.length ? "success" : "outline"} busy={props.activeSessions.length > 0}>
              {props.activeSessions.length ? `${props.activeSessions.length} 个会话` : "空闲"}
            </Badge>
          </header>
          <Show when={props.activeSessions.length > 0} fallback={
            <p class="studio-muted studio-empty">没有正在运行的游戏。从实例页或启动页开始一局。</p>
          }>
            <For each={props.activeSessions}>
              {(session) => (
                <div class="studio-session">
                  <span class="studio-session__pulse" />
                  <div class="studio-session__text">
                    <strong>{nameOf(session.instanceId)}</strong>
                    <span>PID {session.pid ?? "—"} · {session.status === "starting" ? "启动中" : "运行中"}</span>
                  </div>
                  <code>{fmtTimer(sessionDuration({ startedAt: new Date(session.startedAtMs).toISOString(), endedAt: null, status: session.status }, props.now))}</code>
                  <Button size="sm" variant="danger" onClick={() => void stopSession(session.instanceId)}>停止</Button>
                </div>
              )}
            </For>
          </Show>
        </section>

        <section class="fk-card studio-card" aria-label="市场收藏">
          <header class="studio-card__head">
            <div><span class="studio-card__icon"><AppIcon name="star" size={16} /></span><h2>市场收藏</h2></div>
            <Button variant="link" size="sm" onClick={() => props.navigate("/marketplace")}>去市场</Button>
          </header>
          <Show when={props.marketFavorites.length > 0} fallback={<p class="studio-muted studio-empty">在市场卡片上点星标，收藏会出现在这里。</p>}>
            <div class="studio-favorites">
              <For each={props.marketFavorites.slice(0, 6)}>
                {(item) => (
                  <A class="studio-favorite" href={`/marketplace/item/${encodeURIComponent(item.id)}`}>
                    <span>{(() => { const [broken, setBroken] = createSignal(false); return <Show when={!broken() && item.iconUrl} fallback={item.name[0] ?? "M"}><img src={item.iconUrl!} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /></Show>; })()}</span>
                    <strong>{item.name}</strong>
                    <small>{TYPE_LABELS[item.type] ?? item.type}</small>
                  </A>
                )}
              </For>
            </div>
          </Show>
        </section>

        </div>
        <div class="studio-overview__col">
        <section class="fk-card studio-card" aria-label="最近打开">
          <header class="studio-card__head">
            <div><span class="studio-card__icon"><AppIcon name="schedule" size={16} /></span><h2>最近打开</h2></div>
            <Button variant="link" size="sm" onClick={() => props.navigate("/instances")}>{NAV_NAMES.instances}</Button>
          </header>
          <div class="studio-mini-list">
            <For each={props.recentList} fallback={<p class="studio-muted studio-empty">还没有实例。新建或导入一个后会出现在这里。</p>}>
              {(instance) => (
                <A class="studio-mini-row" href={`/instances/${instance.id}`}>
                  <span class="studio-mini-row__dot" data-loader={instance.loader} />
                  <span class="studio-mini-row__name">{instance.name}</span>
                  <span class="studio-mini-row__meta">{loaderLabel(instance.loader)} · {instance.minecraftVersion}</span>
                  <AppIcon name="chevron_right" size={14} />
                </A>
              )}
            </For>
          </div>
        </section>

        <section class="fk-card studio-card studio-health" aria-label="工作区建议">
          <header class="studio-card__head">
            <div><span class="studio-card__icon"><AppIcon name="health_and_safety" size={16} /></span><h2>工作区建议</h2></div>
          </header>
          <ul class="studio-tips">
            <For each={healthTips()}>
              {(tip) => (
                <li>
                  <span class="studio-tip__icon"><AppIcon name={tip.icon} size={15} /></span>
                  <p>{tip.text}</p>
                  <Show when={tip.action}>
                    <Button variant="link" size="sm" onClick={() => tip.action?.()}>{tip.actionLabel}</Button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </section>
        </div>
      </div>

      <section class="fk-card studio-card studio-shortcuts" aria-label="快捷入口">
        <header class="studio-card__head">
          <div><span class="studio-card__icon"><AppIcon name="auto_fix" size={16} /></span><h2>快捷入口</h2></div>
          <span class="studio-muted-inline">命令面板 <kbd class="fk-kbd">Ctrl K</kbd></span>
        </header>
        <div class="studio-shortcut-grid">
          <button type="button" onClick={() => props.changeTab("tools")}><AppIcon name="fact_check" size={17} /><span><strong>崩溃分析</strong><small>粘贴日志找根因</small></span></button>
          <button type="button" onClick={() => props.changeTab("presets")}><AppIcon name="memory" size={17} /><span><strong>JVM 预设</strong><small>一键应用到实例</small></span></button>
          <button type="button" onClick={() => props.changeTab("insights")}><AppIcon name="schedule" size={17} /><span><strong>游玩统计</strong><small>14 天趋势</small></span></button>
          <button type="button" onClick={() => props.navigate("/settings?tab=appearance")}><AppIcon name="palette" size={17} /><span><strong>外观</strong><small>主题与密度</small></span></button>
        </div>
      </section>
    </div>
  );
}

function CollectionsTab(props: { instances: InstanceDto[]; collections: Collection[]; navigate: (path: string) => void }) {
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [color, setColor] = createSignal<Collection["color"]>("sage");
  const [editing, setEditing] = createSignal<Collection | null>(null);
  const [managing, setManaging] = createSignal<Collection | null>(null);
  const [deleting, setDeleting] = createSignal<Collection | null>(null);
  const shownManaging = retained(managing);
  const shownDeleting = retained(deleting);
  const [editName, setEditName] = createSignal("");
  const [editDescription, setEditDescription] = createSignal("");

  const memberNames = (collection: Collection): InstanceDto[] =>
    collection.instanceIds
      .map((id) => props.instances.find((instance) => instance.id === id))
      .filter((instance): instance is InstanceDto => Boolean(instance));

  const create = (): void => {
    if (!name().trim()) return;
    workspaceStore.getState().addCollection({ name: name(), description: description(), color: color() });
    toast.success(`集合「${name().trim()}」已创建`);
    setName("");
    setDescription("");
    setColor("sage");
  };

  const openEdit = (collection: Collection): void => {
    setEditing(collection);
    setEditName(collection.name);
    setEditDescription(collection.description);
  };

  const saveEdit = (): void => {
    const current = editing();
    if (!current || !editName().trim()) return;
    workspaceStore.getState().updateCollection(current.id, { name: editName().trim(), description: editDescription().trim() });
    setEditing(null);
    toast.success("集合已更新");
  };

  const quickCreate = (instanceId: string): void => {
    const id = workspaceStore.getState().addCollection({ name: "新集合", color: "blue" });
    workspaceStore.getState().addInstancesToCollection(id, [instanceId]);
    toast.success("已创建集合并加入实例");
  };

  return (
    <div class="studio-collections">
      <section class="fk-card studio-create" aria-label="创建集合">
        <header class="studio-card__head">
          <div><span class="studio-card__icon"><AppIcon name="collections" size={16} /></span><h2>新建集合</h2></div>
          <span class="studio-muted-inline">集合只保存在本机</span>
        </header>
        <div class="studio-create__grid">
          <TextInput value={name()} onInput={(event) => setName(event.currentTarget.value)} label="名称" placeholder="例如：周末联机" maxlength={32} onKeyDown={(event) => { if (event.key === "Enter" && !event.isComposing) create(); }} />
          <TextInput value={description()} onInput={(event) => setDescription(event.currentTarget.value)} label="描述（可选）" placeholder="一行说明这个集合" maxlength={80} onKeyDown={(event) => { if (event.key === "Enter" && !event.isComposing) create(); }} />
          <div class="studio-color-picker" role="group" aria-label="集合颜色">
            <For each={COLLECTION_COLORS}>
              {(option) => (
                <button
                  type="button"
                  class="studio-color-dot"
                  data-color={option.id}
                  data-active={color() === option.id || undefined}
                  aria-label={option.label}
                  aria-pressed={color() === option.id}
                  title={option.hint}
                  onClick={() => setColor(option.id)}
                />
              )}
            </For>
          </div>
          <Button variant="primary" disabled={!name().trim()} onClick={create}>创建集合</Button>
        </div>
      </section>

      <Show when={props.collections.length > 0} fallback={
        <EmptyState
          icon={<AppIcon name="collections" size={26} />}
          title="还没有集合"
          description="集合可以跨版本与加载器组织实例，例如「周末联机」「整合包测试」「光影截图」。"
        />
      }>
        <div class="studio-collection-grid">
          <For each={props.collections}>
            {(collection) => (
              <article class="fk-card studio-collection" data-color={collection.color}>
                <header>
                  <span class="studio-collection__swatch" />
                  <div>
                    <h3>{collection.name}</h3>
                    <p>{collection.description || "暂无描述"}</p>
                  </div>
                  <Badge size="sm" tone="outline">{collection.instanceIds.length} 个实例</Badge>
                </header>
                <div class="studio-collection__members">
                  <Show when={memberNames(collection).length > 0} fallback={<span class="studio-muted">空集合，添加实例后会显示在这里。</span>}>
                    <For each={memberNames(collection).slice(0, 6)}>
                      {(instance) => <span class="studio-member-chip">{instance.name}</span>}
                    </For>
                    <Show when={collection.instanceIds.length > 6}><span class="studio-member-chip">+{collection.instanceIds.length - 6}</span></Show>
                  </Show>
                </div>
                <footer>
                  <Button size="sm" variant="soft" icon={<AppIcon name="add" size={14} />} onClick={() => setManaging(collection)}>成员</Button>
                  <Button size="sm" variant="ghost" onClick={() => props.navigate(`/instances?collection=${encodeURIComponent(collection.id)}`)}>在实例页筛选</Button>
                  <span class="studio-collection__spacer" />
                  <Tip label="编辑名称与描述">
                    <IconButton label="编辑集合" size="sm" onClick={() => openEdit(collection)}><AppIcon name="edit" size={15} /></IconButton>
                  </Tip>
                  <Tip label="复制成员列表">
                    <IconButton label="复制成员列表" size="sm" onClick={() => { void copyText(memberNames(collection).map((instance) => instance.name).join("\n")).then((ok) => ok ? toast.success("成员列表已复制") : toast.error("复制失败")); }}>
                      <AppIcon name="content_copy" size={15} />
                    </IconButton>
                  </Tip>
                  <Tip label="删除集合">
                    <IconButton label="删除集合" size="sm" tone="danger" onClick={() => setDeleting(collection)}><AppIcon name="delete" size={15} /></IconButton>
                  </Tip>
                </footer>
              </article>
            )}
          </For>
        </div>
      </Show>

      <Show when={props.instances.length > 0}>
      <section class="fk-card studio-quick-collection" aria-label="从实例快速创建集合">
        <header class="studio-card__head">
          <div><span class="studio-card__icon"><AppIcon name="add" size={16} /></span><h2>快速收纳</h2></div>
        </header>
        <p class="studio-muted">点一个实例，立刻创建包含它的集合。</p>
        <div class="studio-chip-row">
          <For each={props.instances.slice(0, 8)}>
            {(instance) => <button type="button" class="studio-instance-chip" onClick={() => quickCreate(instance.id)}><AppIcon name="add" size={13} />{instance.name}</button>}
          </For>
        </div>
      </section>
      </Show>

      <Dialog
        open={Boolean(managing())}
        onClose={() => setManaging(null)}
        title={`管理「${shownManaging()?.name ?? ""}」成员`}
        description="勾选要加入集合的实例；取消勾选即移出。"
        icon={<AppIcon name="collections" size={20} />}
        size="md"
        actions={<Button variant="primary" onClick={() => setManaging(null)}>完成</Button>}
      >
        <div class="studio-member-picker">
          <For each={props.instances}>
            {(instance) => (
              <Checkbox
                checked={Boolean(shownManaging()?.instanceIds.includes(instance.id))}
                onChange={(checked) => {
                  const current = managing();
                  if (!current) return;
                  workspaceStore.getState().toggleCollectionInstance(current.id, instance.id);
                  setManaging({ ...current, instanceIds: checked ? [...current.instanceIds, instance.id] : current.instanceIds.filter((id) => id !== instance.id) });
                }}
                label={instance.name}
                description={`${loaderLabel(instance.loader)} · Minecraft ${instance.minecraftVersion}`}
              />
            )}
          </For>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(editing())}
        onClose={() => setEditing(null)}
        title="编辑集合"
        icon={<AppIcon name="edit" size={20} />}
        actions={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>取消</Button>
            <Button variant="primary" onClick={saveEdit} disabled={!editName().trim()}>保存</Button>
          </>
        }
      >
        <div class="studio-form-stack">
          <TextInput value={editName()} onInput={(event) => setEditName(event.currentTarget.value)} label="名称" maxlength={32} onKeyDown={(event) => { if (event.key === "Enter" && !event.isComposing) saveEdit(); }} />
          <TextArea value={editDescription()} onInput={(event) => setEditDescription(event.currentTarget.value)} label="描述" rows={3} maxlength={120} />
        </div>
      </Dialog>

      <Confirm
        open={Boolean(deleting())}
        onClose={() => setDeleting(null)}
        title={`删除集合「${shownDeleting()?.name ?? ""}」？`}
        message={<p>只会删除集合本身，不会删除其中的实例、存档或 Mod。</p>}
        danger
        confirmText="删除集合"
        onConfirm={() => {
          const current = deleting();
          if (current) workspaceStore.getState().deleteCollection(current.id);
          setDeleting(null);
          toast.success("集合已删除");
        }}
      />
    </div>
  );
}

function InsightsTab(props: {
  instances: InstanceDto[];
  history: import("../api/types").HistorySession[];
  live: import("../api/types").LiveSession[];
  now: number;
  loading: boolean;
}) {
  const [range, setRange] = createSignal<7 | 14 | 30>(14);
  const filteredHistory = createMemo(() => {
    const cutoff = props.now - range() * 86_400_000;
    return props.history.filter((session) => new Date(session.startedAt).getTime() >= cutoff);
  }, [], { equals: (a, b) => a.length === b.length && a.every((item, index) => item === b[index]) });
  const stats = createMemo(() => playtimeStats(filteredHistory(), props.live, props.now, range()));
  const nameOf = (id: string): string => props.instances.find((instance) => instance.id === id)?.name ?? "实例";
  const maxDay = createMemo(() => Math.max(1, ...stats().days.map((day) => day.ms)));
  const maxInstance = createMemo(() => Math.max(1, ...stats().byInstance.map((item) => item.ms)));
  const activeDays = createMemo(() => new Set(filteredHistory().map((session) => new Date(session.startedAt).toISOString().slice(0, 10))));
  const bestDay = createMemo(() => [...stats().days].sort((a, b) => b.ms - a.ms)[0]);

  const exportCsv = (): void => {
    const rows = [
      ["instance", "startedAt", "endedAt", "durationMs", "status"],
      ...filteredHistory().map((session) => [
        nameOf(session.instanceId),
        session.startedAt,
        session.endedAt ?? "",
        String(sessionDuration({ startedAt: session.startedAt, endedAt: session.endedAt, status: session.status })),
        session.status,
      ]),
    ];
    downloadText("flu-playtime.csv", rows.map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv;charset=utf-8");
    toast.success("游玩记录已导出");
  };

  return (
    <div class="studio-insights">
      <div class="studio-range-bar">
        <SegmentedRange value={range()} onChange={setRange} />
        <span class="studio-muted-inline">共 {filteredHistory().length} 条历史会话</span>
        <span class="studio-tool__spacer" />
        <Button size="sm" variant="ghost" icon={<AppIcon name="download" size={14} />} onClick={exportCsv} disabled={filteredHistory().length === 0}>导出 CSV</Button>
      </div>

      <dl class="studio-stats studio-stats--insights" data-loading={props.loading || undefined} aria-busy={props.loading}>
        <div><dt>总时长</dt><dd>{fmtDuration(stats().totalMs)}</dd><span>{range()} 天窗口</span></div>
        <div><dt>会话</dt><dd>{stats().sessions}</dd><span>平均 {fmtDuration(stats().averageMs)}</span></div>
        <div><dt>最长会话</dt><dd>{fmtDuration(stats().longestMs)}</dd><span>最活跃 {bestDay()?.ms ? bestDay()!.label : "—"}</span></div>
        <div><dt>活跃天数</dt><dd>{activeDays().size}</dd><span>共 {range()} 天</span></div>
      </dl>

      <section class="fk-card studio-chart-card" aria-label="每日游玩时长">
        <header class="studio-card__head">
          <div><span class="studio-card__icon"><AppIcon name="schedule" size={16} /></span><h2>每日游玩时长</h2></div>
          <span class="studio-muted-inline">按会话开始时间归入日期</span>
        </header>
        <div class="studio-chart" data-no-reveal="" data-dense={range() === 30 || undefined} data-loading={props.loading || undefined} style={{ "--days": String(stats().days.length) }}>
          <Index each={stats().days}>
            {(day, index) => (
              <div class="studio-chart__col" title={`${day().label} · ${fmtDuration(day().ms)} · ${day().sessions} 次`} style={{ "--i": String(index) }}>
                <div class="studio-chart__track">
                  <div class="studio-chart__bar" style={{ height: `${Math.max(day().ms > 0 ? 4 : 0, (day().ms / maxDay()) * 100)}%` }} data-empty={day().ms === 0 || undefined} />
                </div>
                <span class="studio-chart__label">{day().label}</span>
              </div>
            )}
          </Index>
        </div>
        <Show when={!props.loading && stats().totalMs === 0}>
          <p class="studio-chart-empty">这个时间窗口还没有游玩记录。启动一次游戏后，会话结束时会出现在这里。</p>
        </Show>
      </section>

      <div class="studio-insights__grid">
        <section class="fk-card studio-card" aria-label="按实例统计">
          <header class="studio-card__head">
            <div><span class="studio-card__icon"><AppIcon name="view_in_ar" size={16} /></span><h2>实例时长排行</h2></div>
          </header>
          <Show when={stats().byInstance.length > 0} fallback={props.loading ? <RowsSkeleton /> : <p class="studio-muted studio-empty">暂无数据。</p>}>
            <ul class="studio-rank">
              <Index each={stats().byInstance.slice(0, 8)}>
                {(item, index) => (
                  <li>
                    <span class="studio-rank__index">{index + 1}</span>
                    <div class="studio-rank__body">
                      <div class="studio-rank__top">
                        <A href={`/instances/${item().instanceId}`}>{nameOf(item().instanceId)}</A>
                        <span>{fmtDuration(item().ms)}</span>
                      </div>
                      <ProgressBar value={(item().ms / maxInstance()) * 100} size="sm" label={`${nameOf(item().instanceId)} 游玩占比`} />
                      <small>{item().sessions} 次会话</small>
                    </div>
                  </li>
                )}
              </Index>
            </ul>
          </Show>
        </section>

        <section class="fk-card studio-card" aria-label="最近会话">
          <header class="studio-card__head">
            <div><span class="studio-card__icon"><AppIcon name="history" size={16} /></span><h2>最近会话</h2></div>
          </header>
          <Show when={filteredHistory().length > 0} fallback={props.loading ? <RowsSkeleton /> : <p class="studio-muted studio-empty">暂无历史会话。</p>}>
            <ul class="studio-session-list">
              <For each={[...filteredHistory()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 10)}>
                {(session) => (
                  <li>
                    <span class="studio-session-list__dot" data-status={session.status} />
                    <A href={`/instances/${session.instanceId}`}>{nameOf(session.instanceId)}</A>
                    <span class="studio-session-list__time">{shortDate(session.startedAt)} · {fmtRelative(session.startedAt)}</span>
                    <code>{fmtDuration(sessionDuration({ startedAt: session.startedAt, endedAt: session.endedAt, status: session.status }))}</code>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </section>
      </div>
    </div>
  );
}

const RANGES = ([7, 14, 30] as const).map((value) => ({ value, label: `${value} 天` }));

function SegmentedRange(props: { value: 7 | 14 | 30; onChange: (value: 7 | 14 | 30) => void }) {
  return (
    <Segmented class="studio-range-switch" ariaLabel="统计时间范围" value={props.value} onChange={props.onChange} options={RANGES} />
  );
}

function PresetsTab(props: { instances: InstanceDto[] }) {
  const presets = workspaceStore((state) => state.presets);
  const [selectedId, setSelectedId] = createSignal(props.instances[0]?.id ?? "");
  const update = useUpdateInstance(() => selectedId());
  const [creating, setCreating] = createSignal(false);
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [minMb, setMinMb] = createSignal(1024);
  const [maxMb, setMaxMb] = createSignal(4096);
  const [gc, setGc] = createSignal<JvmPreset["garbageCollector"]>("g1");
  const [extra, setExtra] = createSignal("");
  const [pendingApply, setPendingApply] = createSignal<JvmPreset | null>(null);
  const [deleting, setDeleting] = createSignal<JvmPreset | null>(null);
  const shownApply = retained(pendingApply);
  const shownDeleting = retained(deleting);
  const selected = createMemo(() => props.instances.find((instance) => instance.id === selectedId()));

  const save = (): void => {
    if (!name().trim()) return;
    workspaceStore.getState().savePreset({
      name: name().trim(),
      description: description().trim(),
      minMb: minMb(),
      maxMb: maxMb(),
      garbageCollector: gc(),
      extraArgs: extra().split(/\s+/).map((arg) => arg.trim()).filter(Boolean),
    });
    setCreating(false);
    setName("");
    setDescription("");
    setExtra("");
    toast.success("JVM 预设已保存");
  };

  const apply = (preset: JvmPreset): void => {
    const instance = selected();
    if (!instance) return;
    update.mutate(
      {
        memoryMinMb: preset.minMb,
        memoryMaxMb: preset.maxMb,
        jvmArgs: buildJvmArgs(preset).slice(2),
      },
      {
        onSuccess: () => {
          setPendingApply(null);
          toast.success(`已应用到「${instance.name}」`);
        },
        onError: (error) => toast.error(error instanceof Error ? error.message : "应用失败"),
      },
    );
  };

  return (
    <div class="studio-presets">
      <div class="studio-preset-toolbar">
        <div>
          <h2>JVM 启动预设</h2>
          <p>把内存与 GC 参数保存为预设，一键写入实例设置。</p>
        </div>
        <span class="studio-tool__spacer" />
        <Select
          class="studio-preset-instance"
          value={selectedId()}
          onChange={setSelectedId}
          ariaLabel="应用预设的目标实例"
          options={props.instances.map((instance) => ({ value: instance.id, label: instance.name }))}
          placeholder="选择实例"
        />
        <Button variant="primary" icon={<AppIcon name="add" size={15} />} onClick={() => setCreating(true)}>新建预设</Button>
      </div>

      <div class="studio-preset-grid">
        <For each={presets()}>
          {(preset) => {
            const args = () => buildJvmArgs(preset);
            return (
              <article class="fk-card studio-preset" data-builtin={preset.builtIn || undefined}>
                <header>
                  <div>
                    <h3>{preset.name}</h3>
                    <Show when={preset.builtIn}><Badge size="sm" tone="outline">内置</Badge></Show>
                  </div>
                  <Badge size="sm" tone="accent">{GARBAGE_COLLECTORS.find((item) => item.id === preset.garbageCollector)?.label ?? preset.garbageCollector}</Badge>
                </header>
                <p class="studio-preset__desc">{preset.description || "自定义 JVM 预设"}</p>
                <div class="studio-preset__memory">
                  <span>{preset.minMb} MB</span>
                  <div class="studio-preset__bar"><span style={{ left: `${Math.min(100, (preset.minMb / 12288) * 100)}%`, right: `${100 - Math.min(100, (preset.maxMb / 12288) * 100)}%` }} /></div>
                  <span>{preset.maxMb} MB</span>
                </div>
                <pre class="studio-code studio-code--args">{args().join(" ")}</pre>
                <footer>
                  <Button size="sm" variant="primary" disabled={!selectedId()} onClick={() => setPendingApply(preset)}>
                    应用到 {selected()?.name ?? "实例"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => { void copyText(args().join(" ")).then((ok) => ok ? toast.success("参数已复制") : toast.error("复制失败")); }}>复制参数</Button>
                  <span class="studio-tool__spacer" />
                  <Show when={!preset.builtIn}>
                    <IconButton label="删除预设" size="sm" tone="danger" onClick={() => setDeleting(preset)}><AppIcon name="delete" size={15} /></IconButton>
                  </Show>
                </footer>
              </article>
            );
          }}
        </For>
      </div>

      <Dialog
        open={creating()}
        onClose={() => setCreating(false)}
        title="新建 JVM 预设"
        description="参数只作为默认值；你仍可在实例设置中单独修改。"
        icon={<AppIcon name="memory" size={20} />}
        size="md"
        actions={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>取消</Button>
            <Button variant="primary" onClick={save} disabled={!name().trim()}>保存预设</Button>
          </>
        }
      >
        <div class="studio-form-stack">
          <TextInput value={name()} onInput={(event) => setName(event.currentTarget.value)} label="名称" placeholder="例如：Create 整合包 6G" maxlength={40} onKeyDown={(event) => { if (event.key === "Enter" && !event.isComposing) save(); }} />
          <TextInput value={description()} onInput={(event) => setDescription(event.currentTarget.value)} label="说明" placeholder="用途或适用整合包" maxlength={100} />
          <Slider min={512} max={16384} step={512} value={minMb()} onChange={setMinMb} label="最小内存" format={(value) => `${value} MB`} />
          <Slider min={1024} max={16384} step={512} value={maxMb()} onChange={setMaxMb} label="最大内存" format={(value) => `${value} MB`} />
          <Select
            label="垃圾回收器"
            value={gc()}
            onChange={setGc}
            ariaLabel="垃圾回收器"
            options={GARBAGE_COLLECTORS.map((item) => ({ value: item.id, label: `${item.label} · ${item.hint}` }))}
          />
          <TextArea value={extra()} onInput={(event) => setExtra(event.currentTarget.value)} label="额外 JVM 参数" rows={3} placeholder="-XX:+ParallelRefProcEnabled -Dfile.encoding=UTF-8" />
        </div>
      </Dialog>

      <Confirm
        open={Boolean(pendingApply())}
        onClose={() => setPendingApply(null)}
        title={`应用「${shownApply()?.name ?? ""}」？`}
        message={
          <p>
            将把 <strong>{selected()?.name ?? "所选实例"}</strong> 的内存改为 {shownApply()?.minMb}–{shownApply()?.maxMb} MB，并替换其 JVM 参数。其他设置不受影响。
          </p>
        }
        confirmText="应用"
        loading={update.isPending}
        onConfirm={() => { const preset = pendingApply(); if (preset) apply(preset); }}
      />

      <Confirm
        open={Boolean(deleting())}
        onClose={() => setDeleting(null)}
        title={`删除预设「${shownDeleting()?.name ?? ""}」？`}
        message={<p>已应用到实例的参数不会回滚。</p>}
        danger
        confirmText="删除"
        onConfirm={() => {
          const preset = deleting();
          if (preset) workspaceStore.getState().removePreset(preset.id);
          setDeleting(null);
          toast.success("预设已删除");
        }}
      />
    </div>
  );
}
