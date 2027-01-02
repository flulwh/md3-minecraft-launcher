import { NAV_NAMES } from "../lib/navNames";
import { For, Show, Suspense, createEffect, createMemo, createSignal, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { usePageParams, usePageSearchParams } from "../layout/KeepAlivePages";
import type { CrashDiagnosis, CrashIncidentResponse, CrashSeverity, InstanceDto } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { LogViewer } from "../components/LogViewer";
import { LaunchButton } from "../components/LaunchButton";
import { AccountChip } from "../components/AccountChip";
import { ContentListPanel, ScreenshotsPanel, WorldsPanel } from "../components/ContentListPanel";
import { ContentUpdatePanel } from "../components/ContentUpdatePanel";
import { InstallProgressPanel } from "../components/InstallProgressPanel";
import { BackupPanel } from "../components/BackupPanel";
import { HealthCard } from "../components/HealthCard";
import { DiskUsagePanel } from "../components/DiskUsagePanel";
import { MemoryStatusCard } from "../components/MemoryStatusCard";
import { formatMemoryMb, sliderMarks, sliderMaxMb } from "../lib/memory";
import { FadeShow, InstanceCover, openedOnce } from "../components/InstanceCover";
import { SwitchVersionDialog } from "../components/SwitchVersionDialog";
import {
  useDeleteInstance,
  useHistorySessions,
  useInstance,
  useJavaRuntimes,
  useMemoryRecommendation,
  usePlaytime,
  useSettings,
  useSystemMemory,
  useRepairInstance,
  useUpdateInstance,
} from "../hooks/queries";
import { launchErrorMessage, previewLaunch, resolveAccount, stopSession } from "../lib/actions";
import { gameOptionsApi, launchApi } from "../api/launcherApi";
import { fmtBytes, fmtDateTime, fmtRelative, loaderLabel } from "../lib/format";
import { copyText, fmtDuration, playtimeStats, sessionDuration } from "../lib/toolkit";
import { workspaceStore } from "../stores/workspaceStore";
import { launchStore } from "../stores/launchStore";
import { logStore } from "../stores/logStore";
import { repairStore } from "../stores/repairStore";
import { toast } from "../stores/toastStore";
import { describeDeleteError } from "../lib/deleteErrors";
import { createSyncedForm } from "../lib/syncedForm";
import {
  Badge,
  Button,
  ChipToggle,
  Confirm,
  Dialog,
  ErrorState,
  IconButton,
  ProgressBar,
  Select,
  Skeleton,
  Slider,
  Switch,
  Tabs,
  TextArea,
  TextInput,
  Tip,
  type BadgeTone,
  type TabItem,
} from "../fabrickit";

type DetailTab = "overview" | "mods" | "resourcepacks" | "shaderpacks" | "worlds" | "screenshots" | "log" | "settings";

function parseDetailTab(value: string | undefined): DetailTab {
  return value === "settings" || value === "log" || value === "mods" || value === "resourcepacks" || value === "shaderpacks" || value === "worlds" || value === "screenshots"
    ? value
    : "overview";
}

const TABS: TabItem<DetailTab>[] = [
  { value: "overview", label: "概览", icon: <AppIcon name="info" size={15} /> },
  { value: "mods", label: NAV_NAMES.mods, icon: <AppIcon name="extension" size={15} /> },
  { value: "resourcepacks", label: "资源包", icon: <AppIcon name="palette" size={15} /> },
  { value: "shaderpacks", label: "光影", icon: <AppIcon name="sparkles" size={15} /> },
  { value: "worlds", label: "世界", icon: <AppIcon name="public" size={15} /> },
  { value: "screenshots", label: "截图", icon: <AppIcon name="image" size={15} /> },
  { value: "log", label: "日志", icon: <AppIcon name="terminal" size={15} /> },
  { value: "settings", label: "设置", icon: <AppIcon name="settings" size={15} /> },
];

export function InstanceDetailPage() {
  const params = usePageParams();
  const id = () => params.id;
  const [searchParams, setSearchParams] = usePageSearchParams<{ tab?: string }>();
  const navigate = useNavigate();
  const instance = useInstance(id);
  const [tab, setTab] = createSignal<DetailTab>(parseDetailTab(searchParams.tab));

  // The URL is the source of truth so browser back/forward and deep links
  // (`?tab=settings#backup`) select the same section the address points at.
  createEffect(() => setTab(parseDetailTab(searchParams.tab)));
  const changeTab = (next: DetailTab): void => {
    setTab(next);
    setSearchParams({ tab: next === "overview" ? undefined : next }, { replace: true });
  };

  createEffect(() => {
    const inst = instance.data;
    if (inst) workspaceStore.getState().markInstanceViewed(inst.id);
  });

  const copyLaunchCommand = async (instanceId: string): Promise<void> => {
    const account = resolveAccount(instanceId);
    if (!account) {
      toast.warning("请先添加一个账户");
      navigate("/accounts");
      return;
    }
    try {
      const result = await launchApi.preview(instanceId, account.id);
      const command = [result.command.javaPath, ...result.command.args].map((part) => (/\s/.test(part) ? `"${part}"` : part)).join(" ");
      const ok = await copyText(command);
      if (ok) toast.success("启动命令已复制");
      else toast.error("复制失败");
    } catch (error) {
      toast.error(launchErrorMessage(error, "无法生成启动命令"));
    }
  };

  // Scroll to a deep link like `#backup` once its panel has rendered.
  createEffect(() => {
    tab();
    if (!window.location.hash) return;
    const el = document.getElementById(window.location.hash.slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth" });
  });

  const phase = launchStore((s) => (id() ? (s.byInstance[id()!]?.phase ?? "idle") : "idle"));
  const runningLike = createMemo(() => ["running", "launching", "preparing", "downloading"].includes(phase()));

  return (
    <Show
      when={id() && !instance.isPending}
      fallback={
        <div class="fabric-page page detail-loading" aria-busy="true">
          <Skeleton width={72} height={12} radius={4} />
          <div class="fk-card detail-loading__hero">
            <Skeleton width={56} height={56} radius={6} />
            <div class="detail-loading__lines">
              <Skeleton width="28%" height={18} radius={4} />
              <Skeleton width="40%" height={10} radius={4} />
              <Skeleton width={96} height={20} radius={6} />
            </div>
            <Skeleton width={88} height={28} radius={6} />
          </div>
          <Skeleton width="60%" height={28} radius={6} />
          <div class="fk-card detail-tab-pending">
            <Skeleton width="24%" height={12} radius={4} />
            <Skeleton width="100%" height={10} radius={4} />
            <Skeleton width="82%" height={10} radius={4} />
          </div>
        </div>
      }
    >
      <Show
        when={instance.isError ? undefined : instance.data}
        fallback={
          <div class="fabric-page page page--detail">
            <A class="detail-back" href="/instances"><AppIcon name="arrow_back" size={14} />{NAV_NAMES.instances}</A>
            <ErrorState error={instance.error} onRetry={() => void instance.refetch()} title="无法载入实例" />
          </div>
        }
      >
        {(inst) => (
          <div class="fabric-page page page--detail">
            <A class="detail-back" href="/instances">
              <AppIcon name="arrow_back" size={14} />
              {NAV_NAMES.instances}
            </A>

            <header class="fk-card detail-hero">
              <InstanceCover name={inst().name} iconPath={inst().iconPath} size="hero" />
              <div class="detail-hero__identity">
                <h1 title={inst().name}>{inst().name}</h1>
                <p class="detail-hero__meta">
                  Minecraft {inst().minecraftVersion}
                  <span class="home-hero__dot" />
                  {loaderLabel(inst().loader)}{inst().loaderVersion ? ` ${inst().loaderVersion}` : ""}
                  <span class="home-hero__dot" />
                  {fmtBytes(inst().memoryMaxMb * 1024 * 1024)}
                </p>
                <div class="detail-hero__badges">
                  <AccountChip instanceId={inst().id} />
                  <Show when={runningLike() || phase() === "stopping"}>
                    <Badge size="sm" tone={phase() === "running" ? "success" : "accent"} busy={phase() !== "running"}>
                      <AppIcon name="sports_esports" size={11} filled={phase() === "running"} />
                      {phase() === "running" ? "运行中" : phase() === "stopping" ? "正在停止" : "启动中"}
                    </Badge>
                  </Show>
                </div>
              </div>
              <div class="detail-hero__actions">
                <Tip label="打开游戏目录">
                  <IconButton label="打开游戏目录" onClick={() => void window.launcher?.revealItem(inst().gameDir)}>
                    <AppIcon name="folder_open" size={17} />
                  </IconButton>
                </Tip>
                <Tip label="打开 Mods 目录">
                  <IconButton label="打开 Mods 目录" onClick={() => void window.launcher?.revealItem(`${inst().gameDir}/mods`)}>
                    <AppIcon name="extension" size={17} />
                  </IconButton>
                </Tip>
                <Tip label="复制完整启动命令">
                  <IconButton label="复制启动命令" onClick={() => void copyLaunchCommand(inst().id)}>
                    <AppIcon name="terminal" size={17} />
                  </IconButton>
                </Tip>
                <Show
                  when={runningLike() || phase() === "stopping"}
                  fallback={
                    <>
                      <Button
                        variant="ghost"
                        icon={<AppIcon name="fact_check" size={15} />}
                        onClick={() =>
                          void previewLaunch(inst().id).then(() => {
                            const pf = launchStore.getState().get(inst().id).lastPreflight;
                            const failed = pf?.filter((c) => !c.ok) ?? [];
                            if (pf && pf.length > 0 && failed.length === 0) toast.success("预检通过，环境就绪");
                            else if (failed.length > 0) toast.warning(`预检发现 ${failed.length} 个问题`);
                          })
                        }
                      >
                        预检
                      </Button>
                      <LaunchButton instanceId={inst().id} />
                    </>
                  }
                >
                  <Button
                    variant="danger"
                    icon={<AppIcon name="stop" size={14} filled />}
                    disabled={phase() === "stopping"}
                    onClick={() => void stopSession(inst().id)}
                  >
                    {phase() === "stopping" ? "正在停止…" : "停止游戏"}
                  </Button>
                </Show>
              </div>
            </header>

            <Show when={phase() === "crashed"}>
              <AlertCrash instanceId={inst().id} />
            </Show>

            <Tabs
              class="detail-tabs"
              items={TABS}
              value={tab()}
              onChange={changeTab}
              ariaLabel="实例详情分区"
              actions={
                <span class="detail-tabs__path" title={inst().gameDir}>
                  <AppIcon name="hard_drive" size={13} />
                  {inst().gameDir}
                </span>
              }
            />

            {/* Keep a loading tab from suspending the whole page. */}
            <Suspense fallback={<div class="fk-card detail-tab-pending" aria-busy="true" data-no-reveal=""><Skeleton width="24%" height={12} radius={4} /><Skeleton width="100%" height={10} radius={4} /><Skeleton width="82%" height={10} radius={4} /></div>}>
            <Show when={tab() === "overview"}>
              <OverviewTab instanceId={inst().id} />
            </Show>
            <Show when={tab() === "mods"}>
              <ContentListPanel
                instanceId={inst().id}
                kind="mod"
                icon="extension"
                title="Mods"
                subtitle="已安装的模组，关闭后游戏将跳过加载"
                emptyHint="该实例尚未安装任何 Mod，稍后可从市场一键安装"
              />
            </Show>
            <Show when={tab() === "resourcepacks"}>
              <ContentListPanel
                instanceId={inst().id}
                kind="resourcepack"
                icon="palette"
                title="资源包"
                subtitle="纹理、音效与界面美化资源包"
                emptyHint="该实例尚未安装任何资源包"
              />
            </Show>
            <Show when={tab() === "shaderpacks"}>
              <ContentListPanel
                instanceId={inst().id}
                kind="shaderpack"
                icon="sparkles"
                title="光影包"
                subtitle="Iris 或 OptiFine 使用的光影包，可启用、停用或从本机导入"
                emptyHint="该实例尚未安装任何光影包，可从市场安装或导入 zip"
              />
            </Show>
            <Show when={tab() === "worlds"}>
              <WorldsPanel instanceId={inst().id} gameDir={inst().gameDir} />
            </Show>
            <Show when={tab() === "screenshots"}>
              <ScreenshotsPanel instanceId={inst().id} gameDir={inst().gameDir} />
            </Show>
            <Show when={tab() === "log"}>
              <LogViewer instanceId={inst().id} />
            </Show>
            <Show when={tab() === "settings"}>
              <SettingsForm inst={inst()} onDeleted={() => navigate("/instances")} />
            </Show>
            </Suspense>
          </div>
        )}
      </Show>
    </Show>
  );
}

function AlertCrash(props: { instanceId: string }) {
  const crashReason = launchStore((s) => s.byInstance[props.instanceId]?.crashReason);
  const diagnosis = launchStore((s) => s.byInstance[props.instanceId]?.crashDiagnosis);
  const sessionId = launchStore((s) => s.byInstance[props.instanceId]?.sessionId);
  return (
    <div class="crash-banner" role="alert">
      <div class="crash-banner__head">
        <span class="crash-banner__icon"><AppIcon name="report" size={16} /></span>
        <div class="crash-banner__title">
          <strong>上次启动异常退出</strong>
          <span>{crashReason() ?? "未知原因"}</span>
        </div>
      </div>
      <Show when={diagnosis()}>
        {(diag) => (
          <CrashDiagnosisPanel
            instanceId={props.instanceId}
            sessionId={sessionId() ?? null}
            diagnosis={diag()}
          />
        )}
      </Show>
    </div>
  );
}

const SEVERITY_TONE: Record<CrashSeverity, BadgeTone> = {
  fatal: "danger",
  warning: "warning",
  info: "accent",
};

function CrashDiagnosisPanel(props: {
  instanceId: string;
  sessionId: string | null;
  diagnosis: CrashDiagnosis;
}) {
  const instance = useInstance(() => props.instanceId);
  const updateInstance = useUpdateInstance(() => props.instanceId);
  const [reportOpen, setReportOpen] = createSignal(false);
  const [report, setReport] = createSignal<CrashIncidentResponse | null>(null);
  const [reportLoading, setReportLoading] = createSignal(false);
  const [fixing, setFixing] = createSignal(false);

  const openReport = async (): Promise<void> => {
    setReportOpen(true);
    if (!props.sessionId || report()) return;
    setReportLoading(true);
    try {
      const { incident } = await import("../api/launcherApi").then((m) => ({ incident: m.launchApi.incident }));
      setReport(await incident(props.sessionId));
    } catch {
      toast.warning("无法读取崩溃报告");
    } finally {
      setReportLoading(false);
    }
  };

  // OOM is the one fix we can apply safely with existing instance settings:
  // bump the per-instance max heap. Everything else surfaces guidance only.
  const applyFix = async (): Promise<void> => {
    const inst = instance.data;
    if (!inst) return;
    if (props.diagnosis.headline.category !== "oom") return;
    setFixing(true);
    try {
      const bumped = Math.min(Math.max(inst.memoryMaxMb * 2, 2048), sliderMaxMb(undefined, inst.memoryMaxMb));
      await updateInstance.mutateAsync({ memoryMaxMb: bumped });
      toast.success(`已将实例内存上调至 ${bumped} MB`);
    } catch {
      toast.error("内存调整失败");
    } finally {
      setFixing(false);
    }
  };

  const head = () => props.diagnosis.headline;
  const extraFindings = createMemo(() =>
    props.diagnosis.findings.filter((f) => f.category !== head().category).slice(0, 3),
  );

  return (
    <div class="crash-diagnosis">
      <div class="crash-diagnosis__head">
        <Badge size="sm" tone={SEVERITY_TONE[head().severity] ?? "danger"}>{severityLabel(head().severity)}</Badge>
        <strong>{head().summary}</strong>
        <Badge size="sm" tone={props.diagnosis.exitCode.severity === "fatal" ? "danger" : "outline"}>{props.diagnosis.exitCode.described}</Badge>
        <Show when={head().autoFixable}>
          <Badge size="sm" tone="accent"><AppIcon name="auto_fix" size={11} />可自动修复</Badge>
        </Show>
      </div>
      <p class="crash-diagnosis__detail">{head().detail}</p>
      <Show when={head().suggestedFix}>
        <p class="crash-diagnosis__fix"><strong>建议</strong>{head().suggestedFix}</p>
      </Show>
      <Show when={extraFindings().length > 0}>
        <ul class="crash-diagnosis__findings">
          <For each={extraFindings()}>{(finding) => <li>{finding.summary}</li>}</For>
        </ul>
      </Show>
      <Show when={props.diagnosis.evidence.length > 0}>
        <pre class="crash-diagnosis__evidence">{props.diagnosis.evidence.slice(0, 8).join("\n")}</pre>
      </Show>
      <div class="crash-diagnosis__actions">
        <Show when={head().autoFixable && head().category === "oom"}>
          <Button size="sm" variant="soft" loading={fixing()} onClick={() => void applyFix()}>
            一键修复（增大内存）
          </Button>
        </Show>
        <Show when={props.sessionId}>
          <Button size="sm" variant="ghost" loading={reportLoading()} onClick={() => void openReport()}>
            查看完整报告
          </Button>
        </Show>
      </div>

      <Dialog
        open={reportOpen()}
        onClose={() => setReportOpen(false)}
        title="崩溃速查"
        description="来自本次会话的崩溃报告文件"
        size="lg"
        actions={<Button variant="ghost" onClick={() => setReportOpen(false)}>关闭</Button>}
      >
        <Show when={reportLoading()}>
          <div class="report-loading"><Skeleton width="100%" height={12} /><Skeleton width="82%" height={12} /><Skeleton width="64%" height={12} /></div>
        </Show>
        <Show when={report()?.crashReport}>
          {(crashReport) => <pre class="report-pre">{crashReport()}</pre>}
        </Show>
        <Show when={report() && !report()!.crashReport}>
          <p class="confirm-muted">该会话没有生成详细报告文件。</p>
        </Show>
      </Dialog>
    </div>
  );
}

function severityLabel(sev: CrashSeverity): string {
  if (sev === "fatal") return "致命";
  if (sev === "warning") return "警告";
  return "提示";
}

/** Each overview card loads on its own, so one slow query never holds back the rest. */
function PanelSlot(props: { children: JSX.Element }) {
  return (
    <Suspense fallback={<div class="fk-card detail-tab-pending" aria-busy="true" data-no-reveal=""><Skeleton width="24%" height={12} radius={4} /><Skeleton width="100%" height={10} radius={4} /><Skeleton width="70%" height={10} radius={4} /></div>}>
      {props.children}
    </Suspense>
  );
}

function OverviewTab(props: { instanceId: string }) {
  const preflight = launchStore((s) => s.byInstance[props.instanceId]?.lastPreflight);
  const instance = useInstance(() => props.instanceId);
  return (
    <Show when={instance.data}>
      {(inst) => (
        <div class="detail-overview">
          <InstallProgressPanel instanceId={props.instanceId} />
          <PanelSlot><HealthCard instanceId={props.instanceId} scrollKey="health" /></PanelSlot>
          <ContentUpdatePanel instanceId={props.instanceId} compact />

          <div class="detail-columns">
            <div class="detail-stack">
              <InstanceNotes instanceId={props.instanceId} />
              <PanelSlot><InstancePlaytime instanceId={props.instanceId} /></PanelSlot>
              <InstanceCollections instanceId={props.instanceId} />
              <PanelSlot><BackupPanel instanceId={props.instanceId} scrollKey="backup" /></PanelSlot>
            </div>
            <div class="detail-stack">
              <PanelSlot><DiskUsagePanel instanceId={props.instanceId} scrollKey="disk" /></PanelSlot>

              <section class="fk-card detail-facts" aria-label="运行信息">
                <header class="detail-card-head">
                  <span class="detail-card-head__icon"><AppIcon name="info" size={16} /></span>
                  <h2>运行信息</h2>
                </header>
                <Show when={preflight() && preflight()!.length > 0}>
                  <div class="preflight" id="preflight">
                    <span class="preflight__label">最近预检</span>
                    <div class="preflight__chips">
                      <For each={preflight() ?? []}>
                        {(check) => (
                          <Tip label={check.detail || check.name}>
                            <Badge size="sm" tone={check.ok ? "success" : "danger"}>
                              <AppIcon name={check.ok ? "check_circle" : "cancel"} size={11} />
                              {check.name}
                            </Badge>
                          </Tip>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>
                <dl class="fact-list">
                  <div><dt>游戏目录</dt><dd><DirPath path={inst().gameDir} /></dd></div>
                  <div><dt>版本信息</dt><dd>Minecraft {inst().minecraftVersion}{inst().loader !== "vanilla" ? ` · ${loaderLabel(inst().loader)}${inst().loaderVersion ? ` ${inst().loaderVersion}` : ""}` : ""}</dd></div>
                  <div><dt>内存分配</dt><dd>{inst().memoryMinMb ?? "-"} – {inst().memoryMaxMb} MB</dd></div>
                  <div><dt>窗口</dt><dd>{inst().fullscreen ? "全屏" : inst().width && inst().height ? `${inst().width} × ${inst().height}` : "默认尺寸"}</dd></div>
                  <div><dt>自动连接</dt><dd>{inst().serverIp ?? "未设置"}</dd></div>
                  <div><dt>创建时间</dt><dd>{fmtDateTime(inst().createdAt)}</dd></div>
                  <Show when={inst().jvmArgs.length > 0}>
                    <div class="fact-list__wide"><dt>JVM 参数</dt><dd><For each={inst().jvmArgs}>{(arg) => <code>{arg}</code>}</For></dd></div>
                  </Show>
                </dl>
              </section>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
}

function InstanceNotes(props: { instanceId: string }) {
  const instance = useInstance(() => props.instanceId);
  const updateInstance = useUpdateInstance(() => props.instanceId);
  const saved = () => instance.data?.notes ?? workspaceStore.getState().notes[props.instanceId] ?? "";
  const [draft, setDraft] = createSignal(saved());
  const [dirty, setDirty] = createSignal(false);
  createEffect(() => {
    setDraft(instance.data?.notes ?? workspaceStore.getState().notes[props.instanceId] ?? "");
    setDirty(false);
  });
  const save = (): void => {
    updateInstance.mutate(
      { notes: draft() },
      { onSuccess: () => { setDirty(false); toast.success("备注已保存"); }, onError: (err) => toast.error(err instanceof Error ? err.message : "备注保存失败") },
    );
  };
  return (
    <section class="fk-card detail-notes" aria-label="实例备注">
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="notebook" size={16} /></span>
        <h2>备注</h2>
        <span class="detail-card-head__spacer" />
        <FadeShow when={draft()}>
          <Button
            size="sm"
            variant="ghost"
            icon={<AppIcon name="content_copy" size={13} />}
            onClick={() => void copyText(draft()).then((ok) => ok ? toast.success("备注已复制") : toast.error("复制失败"))}
          >
            复制
          </Button>
        </FadeShow>
      </header>
      <TextArea
        value={draft()}
        onInput={(event) => { setDraft(event.currentTarget.value); setDirty(true); }}
        placeholder="记录服务器地址、Mod 调整、版本升级计划或联机约定…"
        rows={4}
        maxlength={10000}
        aria-label="实例备注"
      />
      <div class="detail-notes__foot">
        <span>{draft().length} / 10000 · {dirty() ? "有未保存的修改" : "已保存"}</span>
        <span class="detail-card-head__spacer" />
        <Button size="sm" variant="soft" disabled={!dirty() || updateInstance.isPending} loading={updateInstance.isPending} onClick={save}>保存备注</Button>
      </div>
    </section>
  );
}

function InstancePlaytime(props: { instanceId: string }) {
  const history = useHistorySessions(100);
  const playtime = usePlaytime();
  const sessions = createMemo(() => (history.data?.sessions ?? []).filter((session) => session.instanceId === props.instanceId));
  const stats = createMemo(() => playtimeStats(sessions(), [], Date.now(), 7));
  const allTime = createMemo(() => playtime.data?.instances.find((i) => i.instanceId === props.instanceId)?.totalSeconds);
  const last = createMemo(() => [...sessions()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]);
  return (
    <section class="fk-card detail-playtime" aria-label="游玩统计">
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="schedule" size={16} /></span>
        <h2>游玩统计</h2>
        <span class="detail-card-head__spacer" />
        <A class="detail-card-head__link" href="/studio?tab=insights">{NAV_NAMES.insights}<AppIcon name="chevron_right" size={13} /></A>
      </header>
      <dl class="detail-playtime__stats">
        <div><dt>总时长</dt><dd>{allTime() !== undefined ? fmtDuration(allTime()! * 1000) : fmtDuration(stats().totalMs)}</dd></div>
        <div><dt>会话</dt><dd>{allTime() !== undefined ? playtime.data?.instances.find((i) => i.instanceId === props.instanceId)?.sessions ?? sessions().length : sessions().length}</dd></div>
        <div><dt>近 7 天</dt><dd>{fmtDuration(stats().days.reduce((sum, day) => sum + day.ms, 0))}</dd></div>
      </dl>
      <Show when={last()} fallback={<p class="studio-muted">还没有游玩记录。启动一次游戏后会开始累计。</p>}>
        <p class="detail-playtime__last">
          <AppIcon name="history" size={13} />
          最近一次 {fmtRelative(last()!.startedAt)} · {fmtDuration(sessionDuration({ startedAt: last()!.startedAt, endedAt: last()!.endedAt, status: last()!.status }))}
        </p>
      </Show>
    </section>
  );
}

function InstanceCollections(props: { instanceId: string }) {
  const collections = workspaceStore((state) => state.collections);
  return (
    <section class="fk-card detail-collections" aria-label="所属集合">
      <header class="detail-card-head">
        <span class="detail-card-head__icon"><AppIcon name="collections" size={16} /></span>
        <h2>集合</h2>
        <span class="detail-card-head__spacer" />
        <A class="detail-card-head__link" href="/studio?tab=collections">管理<AppIcon name="chevron_right" size={13} /></A>
      </header>
      <Show when={collections().length > 0} fallback={<p class="studio-muted">还没有集合。前往工作室创建，把常玩的实例放在一起。</p>}>
        <div class="detail-collections__chips">
          <For each={collections()}>
            {(collection) => (
              <ChipToggle
                active={collection.instanceIds.includes(props.instanceId)}
                onClick={() => workspaceStore.getState().toggleCollectionInstance(collection.id, props.instanceId)}
                title={collection.instanceIds.includes(props.instanceId) ? "点击移出集合" : "点击加入集合"}
              >
                <span class="instance-collection-dot" data-color={collection.color} />
                {collection.name}
              </ChipToggle>
            )}
          </For>
        </div>
        <p class="studio-hint">点一下即可加入或移出集合。</p>
      </Show>
    </section>
  );
}

function DirPath(props: { path: string }) {
  const copy = (): void => {
    void window.launcher?.writeText(props.path);
    toast.success("路径已复制");
  };
  return (
    <Tip label="点击复制路径">
      <button type="button" class="dir-path" onClick={copy}>
        <span>{props.path}</span>
        <AppIcon name="content_copy" size={12} />
      </button>
    </Tip>
  );
}

interface SettingsFormProps {
  inst: InstanceDto;
  onDeleted: () => void;
}

function GameOptionsSection(props: { instanceId: string }) {
  // Row objects stay stable while typing so <For> keeps the focused input.
  const [rows, setRows] = createSignal<Array<{ key: string; value: string }>>([]);
  const [edits, setEdits] = createSignal<Record<string, string>>({});
  const valueOf = (row: { key: string; value: string }) => edits()[row.key] ?? row.value;
  const [exists, setExists] = createSignal(true);
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [dirty, setDirty] = createSignal(false);
  const [filter, setFilter] = createSignal("");
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await gameOptionsApi.get(props.instanceId);
      setExists(payload.exists);
      setRows(payload.entries);
      setEdits({});
      setDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取 options.txt 失败");
    } finally {
      setLoading(false);
    }
  };
  createEffect(() => { void props.instanceId; void load(); });
  const visible = createMemo(() => {
    const q = filter().trim().toLowerCase();
    if (!q) return rows();
    return rows().filter((r) => r.key.toLowerCase().includes(q) || r.value.toLowerCase().includes(q) || valueOf(r).toLowerCase().includes(q));
  });
  const updateRow = (key: string, value: string) => {
    setEdits((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await gameOptionsApi.save(props.instanceId, rows().map((r) => ({ ...r, value: valueOf(r) })));
      setDirty(false);
      setExists(true);
      toast.success("游戏选项已保存");
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存 options.txt 失败");
      toast.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };
  return (
    <section class="fk-card set-section" aria-label="游戏选项">
      <header class="set-section__head">
        <span class="set-section__icon"><AppIcon name="tune" size={17} /></span>
        <div><h2>游戏选项（options.txt）</h2><p>调节游戏内选项；视频、语言与按键绑定。修改前请先关闭游戏。</p></div>
      </header>
      <div class="set-section__body">
        <Show when={loading()} fallback={
          <>
            <Show when={error()}>
              <div class="set-row" role="alert"><div class="set-row__text"><p>{error()}</p></div><Button size="sm" variant="ghost" onClick={() => void load()}>重试</Button></div>
            </Show>
            <Show when={!error()}>
              <Show when={!exists()}>
                <div class="set-row"><div class="set-row__text"><p>还没有 options.txt；首次进入游戏后会自动生成，也可以直接编辑并保存。</p></div></div>
              </Show>
              <div class="set-row" data-wide>
                <div class="set-row__text"><h3>筛选选项</h3><p>按名称或值快速定位。</p></div>
                <div class="set-row__control"><TextInput placeholder="例如 renderDistance 或 12" value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} aria-label="筛选游戏选项" /></div>
              </div>
              <div class="set-row" data-wide>
                <div class="set-row__text"><h3>选项列表</h3><p>共 {rows().length} 项</p></div>
                <div class="set-row__control options-list">
                  <For each={visible()}>
                    {(row) => (
                      <label class="options-row">
                        <span class="options-row__key">{row.key}</span>
                        <TextInput value={valueOf(row)} onInput={(e) => updateRow(row.key, e.currentTarget.value)} aria-label={row.key} />
                      </label>
                    )}
                  </For>
                  <Show when={visible().length === 0}><p class="confirm-muted">没有匹配的选项。</p></Show>
                </div>
              </div>
              <div class="set-row"><div class="set-row__text"><p>{dirty() ? "有未保存的选项更改。" : "选项已是最新。"}</p></div>
                <div class="set-row__control">
                  <Button size="sm" variant="primary" disabled={!dirty() || saving()} loading={saving()} onClick={() => void save()}>保存游戏选项</Button>
                </div>
              </div>
            </Show>
          </>
        }>
          <div class="detail-options-loading" aria-busy="true"><Skeleton width="30%" height={12} radius={4} /><Skeleton width="100%" height={28} radius={6} /><Skeleton width="100%" height={28} radius={6} /></div>
        </Show>
      </div>
    </section>
  );
}
function SettingsForm(props: SettingsFormProps) {
  const update = useUpdateInstance(() => props.inst.id);
  const java = useJavaRuntimes();
  const memoryRecommendation = useMemoryRecommendation(() => props.inst.id);
  const settings = useSettings();
  const systemMemory = useSystemMemory();
  const memoryAuto = () => settings.data?.memoryAuto === true;
  const memoryMax = () => sliderMaxMb(systemMemory.data?.totalMemMb, memory());
  const repair = useRepairInstance(() => props.inst.id);
  const repairProgress = repairStore((s) => s.active[props.inst.id]);
  const deleteInstance = useDeleteInstance();

  const [name, setName] = createSignal(props.inst.name);
  const [memory, setMemory] = createSignal(props.inst.memoryMaxMb);
  const [javaPath, setJavaPath] = createSignal(props.inst.javaPath ?? "");
  const [serverIp, setServerIp] = createSignal(props.inst.serverIp ?? "");
  const [fullscreen, setFullscreen] = createSignal(props.inst.fullscreen);
  const [autoBackup, setAutoBackup] = createSignal(props.inst.autoBackup);
  const [width, setWidth] = createSignal(String(props.inst.width ?? ""));
  const [height, setHeight] = createSignal(String(props.inst.height ?? ""));
  const [jvmArgsText, setJvmArgsText] = createSignal(props.inst.jvmArgs.join("\n"));
  const [tags, setTags] = createSignal<string[]>(props.inst.tags);
  const [tagInput, setTagInput] = createSignal("");
  const [customGameDir, setCustomGameDir] = createSignal(props.inst.customGameDir ?? "");
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [repairOpen, setRepairOpen] = createSignal(false);
  const [versionOpen, setVersionOpen] = createSignal(false);
  const versionMounted = openedOnce(versionOpen);

  const form = createSyncedForm(() => ({
    name: props.inst.name,
    memory: props.inst.memoryMaxMb,
    javaPath: props.inst.javaPath ?? "",
    serverIp: props.inst.serverIp ?? "",
    fullscreen: props.inst.fullscreen,
    autoBackup: props.inst.autoBackup,
    width: String(props.inst.width ?? ""),
    height: String(props.inst.height ?? ""),
    jvmArgsText: props.inst.jvmArgs.join("\n"),
    tags: [...props.inst.tags],
    customGameDir: props.inst.customGameDir ?? "",
  }), {
    name: [name, setName],
    memory: [memory, setMemory],
    javaPath: [javaPath, setJavaPath],
    serverIp: [serverIp, setServerIp],
    fullscreen: [fullscreen, setFullscreen],
    autoBackup: [autoBackup, setAutoBackup],
    width: [width, setWidth],
    height: [height, setHeight],
    jvmArgsText: [jvmArgsText, setJvmArgsText],
    tags: [tags, setTags],
    customGameDir: [customGameDir, setCustomGameDir],
  });
  const dirty = form.dirty;

  const applyTag = (tag: string): void => {
    const cleaned = tag.trim();
    if (cleaned && cleaned.length <= 32 && tags().length < 32 && !tags().includes(cleaned)) {
      setTags((prev) => [...prev, cleaned]);
    }
    setTagInput("");
  };

  const buildPatch = () => ({
    ...(name().trim() !== props.inst.name ? { name: name().trim() } : {}),
    memoryMaxMb: memory(),
    // null clears a stored value; omitting the key would silently keep it.
    javaPath: javaPath() || null,
    serverIp: serverIp().trim() || null,
    fullscreen: fullscreen(),
    autoBackup: autoBackup(),
    width: width() === "" ? null : Number(width()),
    height: height() === "" ? null : Number(height()),
    jvmArgs: jvmArgsText().split("\n").map((s) => s.trim()).filter(Boolean),
    tags: tags().map((t) => t.trim()).filter(Boolean),
    ...(customGameDir() !== (props.inst.customGameDir ?? "")
      ? { customGameDir: customGameDir().trim() || null }
      : {}),
  });

  const reset = (): void => {
    form.reset();
    setTagInput("");
  };

  const javaOptions = createMemo(() => [
    { value: "", label: "自动选择（按版本要求）" },
    ...(java.data ?? []).map((rt) => ({
      value: rt.path,
      label: `Java ${rt.majorVersion} · ${rt.architecture}${rt.vendor ? ` · ${rt.vendor}` : ""}${rt.available === false ? " · 不可用" : ""}`,
      disabled: rt.available === false,
    })),
  ]);

  return (
    <div class="detail-settings" data-dirty={dirty() || undefined}>
      <section class="fk-card set-section" aria-label="基本信息">
        <header class="set-section__head">
          <span class="set-section__icon"><AppIcon name="tune" size={17} /></span>
          <div><h2>基本信息</h2><p>名称、标签与固定版本</p></div>
        </header>
        <div class="set-section__body">
          <div class="set-row">
            <div class="set-row__text"><h3>实例名称</h3><p>会显示在实例页、主页与启动日志中。</p></div>
            <div class="set-row__control"><TextInput class="detail-name-input" value={name()} onInput={(event) => setName(event.currentTarget.value)} aria-label="实例名称" /></div>
          </div>
          <div class="set-row" data-wide>
            <div class="set-row__text"><h3>标签</h3><p>用标签归类实例，便于列表筛选与搜索；单个不超过 32 字符，最多 32 个。</p></div>
            <div class="set-row__control detail-tags">
              <Show when={tags().length > 0} fallback={<span class="confirm-muted">暂无标签</span>}>
                <For each={tags()}>
                  {(tag) => (
                    <span class="detail-tag">
                      <AppIcon name="label" size={10} />
                      {tag}
                      <button type="button" aria-label={`移除标签 ${tag}`} onClick={() => setTags((prev) => prev.filter((x) => x !== tag))}>
                        <AppIcon name="close" size={10} />
                      </button>
                    </span>
                  )}
                </For>
              </Show>
              <TextInput
                class="detail-tag-input"
                value={tagInput()}
                maxLength={32}
                placeholder="输入标签后按 Enter 添加"
                onInput={(event) => setTagInput(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    applyTag(tagInput());
                  }
                }}
                aria-label="添加标签"
              />
            </div>
          </div>
          <div class="set-row">
            <div class="set-row__text"><h3>版本与加载器</h3><p>切换后会重新安装游戏文件，存档会保留。</p></div>
            <div class="set-row__control">
              <Badge size="md" tone="outline">Minecraft {props.inst.minecraftVersion} · {loaderLabel(props.inst.loader)}</Badge>
              <Button size="sm" variant="soft" onClick={() => setVersionOpen(true)}>切换版本</Button>
            </div>
          </div>
        </div>
      </section>

      <section class="fk-card set-section" aria-label="运行配置">
        <header class="set-section__head">
          <span class="set-section__icon"><AppIcon name="rocket_launch" size={17} /></span>
          <div><h2>运行配置</h2><p>内存、Java、窗口与启动参数</p></div>
        </header>
        <div class="set-section__body">
          <div class="set-row" data-wide>
            <div class="set-row__text"><h3>最大内存</h3><p>可按本机内存手动分配，也可在设置中开启自动分配。大型整合包常见 6–10 GB。</p></div>
            <div class="set-row__control">
              <MemoryStatusCard failed={systemMemory.isError}
                snapshot={systemMemory.data}
                auto={memoryAuto()}
                recommendedMb={memoryRecommendation.data?.recommendedMb ?? systemMemory.data?.recommendedMb}
                reason={memoryRecommendation.data?.reason ?? systemMemory.data?.reason}
              />
              <Show when={memoryAuto()}>
                <p class="detail-memory-hint">已开启自动分配，启动时会按当前可用内存重新计算，不再使用下方保存值。</p>
              </Show>
              <div class="set-slider detail-slider">
                <Slider value={memory()} onChange={setMemory} min={512} max={memoryMax()} step={256} marks={sliderMarks(memoryMax())} format={formatMemoryMb} disabled={memoryAuto()} />
              </div>
              <Show when={memoryRecommendation.data}>
                {(rec) => (
                  <div class="detail-memory-hint">
                    <span>推荐 {formatMemoryMb(rec().recommendedMb)}（{rec().reason}）</span>
                    <Button size="sm" variant="ghost" disabled={memoryAuto()} onClick={() => setMemory(rec().recommendedMb)}>
                      采用推荐
                    </Button>
                  </div>
                )}
              </Show>
            </div>
          </div>
          <div class="set-row" id="instance-java">
            <div class="set-row__text"><h3>Java 运行时</h3><p>留空则由启动器按 Minecraft 版本要求自动匹配。</p></div>
            <div class="set-row__control">
              <Select class="set-select" value={javaPath()} onChange={setJavaPath} ariaLabel="Java 运行时" options={javaOptions()} />
            </div>
          </div>
          <div class="set-row">
            <div class="set-row__text"><h3>窗口</h3><p>自定义启动窗口尺寸，或直接全屏进入游戏。</p></div>
            <div class="set-row__control detail-window">
              <TextInput class="detail-window__input" type="number" min={320} max={16384} placeholder="宽" value={width()} onInput={(event) => setWidth(event.currentTarget.value)} aria-label="窗口宽度" />
              <span>×</span>
              <TextInput class="detail-window__input" type="number" min={240} max={16384} placeholder="高" value={height()} onInput={(event) => setHeight(event.currentTarget.value)} aria-label="窗口高度" />
              <Switch checked={fullscreen()} onChange={setFullscreen} label="全屏" />
            </div>
          </div>
          <div class="set-row">
            <div class="set-row__text"><h3>自动连接服务器</h3><p>启动后直接进入该服务器；留空则不自动连接。</p></div>
            <div class="set-row__control"><TextInput class="detail-ip-input" value={serverIp()} placeholder="mc.example.com:25565" onInput={(event) => setServerIp(event.currentTarget.value)} aria-label="自动连接服务器" /></div>
          </div>
          <div class="set-row">
            <div class="set-row__text"><h3>启动前自动备份</h3><p>每次启动前自动创建一个实例备份（保存存档与配置）；备份可在备份面板还原。</p></div>
            <div class="set-row__control"><Switch checked={autoBackup()} onChange={setAutoBackup} ariaLabel="启动前自动备份" /></div>
          </div>
          <div class="set-row" data-wide>
            <div class="set-row__text"><h3>额外 JVM 参数</h3><p>每行一条，例如 -XX:+UseG1GC；会追加到该实例的启动命令。</p></div>
            <div class="set-row__control"><TextArea rows={3} fullWidth class="set-jvm" value={jvmArgsText()} onInput={(event) => setJvmArgsText(event.currentTarget.value)} aria-label="额外 JVM 参数" /></div>
          </div>
        </div>
      </section>

      <section class="fk-card set-section" aria-label="维护">
        <header class="set-section__head">
          <span class="set-section__icon"><AppIcon name="healing" size={17} /></span>
          <div><h2>维护</h2><p>校验文件与移除实例</p></div>
        </header>
        <div class="set-section__body">
          <div class="set-row">
            <div class="set-row__text"><h3>修复游戏文件</h3><p>校验并重新下载缺失或损坏的库、资源与本地库。</p></div>
            <div class="set-row__control"><Button variant="soft" icon={<AppIcon name="build" size={15} />} disabled={repair.isPending} onClick={() => setRepairOpen(true)}>修复</Button></div>
          </div>
          <Show when={repair.isPending && repairProgress()}>
            {(progress) => (
              <div class="repair-progress">
                <ProgressBar
                  value={progress().total > 0 ? Math.round((progress().current / progress().total) * 100) : null}
                  indeterminate={progress().total <= 0}
                  tone="accent"
                  size="sm"
                  label="修复进度"
                />
                <span>{progress().stage} {progress().current}/{progress().total}</span>
              </div>
            )}
          </Show>
          <div class="set-row">
            <div class="set-row__text"><h3 class="danger-text">删除此实例</h3><p>将永久删除本地游戏文件（含存档、配置、Mod 与资源包），此操作无法撤销。</p></div>
            <div class="set-row__control"><Button variant="danger" icon={<AppIcon name="delete" size={15} />} onClick={() => setConfirmDelete(true)}>删除</Button></div>
          </div>
          <div class="set-row" data-wide>
            <div class="set-row__text">
              <h3>自定义游戏目录</h3>
              <p>将 .minecraft 指向其他位置（存档、模组、资源包都会读写该目录）；留空使用启动器管理的默认目录。当前：{props.inst.gameDir}</p>
            </div>
            <div class="set-row__control detail-tags">
              <TextInput
                class="detail-tag-input"
                value={customGameDir()}
                onInput={(event) => setCustomGameDir(event.currentTarget.value)}
                placeholder="默认目录"
                aria-label="自定义游戏目录"
              />
              <Button
                size="sm"
                variant="soft"
                onClick={() => void window.launcher?.pickFolder().then((dir) => { if (dir) setCustomGameDir(dir); })}
              >
                浏览…
              </Button>
            </div>
          </div>
        </div>
      </section>

      <GameOptionsSection instanceId={props.inst.id} />

      <FadeShow when={dirty()}>
        <div class="settings-savebar" role="status">
          <span class="settings-savebar__dot" />
          <span class="settings-savebar__text">有未保存的更改</span>
          <Button size="sm" variant="ghost" disabled={update.isPending} onClick={reset}>放弃</Button>
          <Button
            size="sm"
            variant="primary"
            disabled={update.isPending}
            loading={update.isPending}
            onClick={() =>
              update.mutate(buildPatch(), {
                onSuccess: () => {
                  form.reset();
                  toast.success("设置已保存");
                },
                onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
              })
            }
          >
            保存更改
          </Button>
        </div>
      </FadeShow>

      <Show when={versionMounted()}>
        <SwitchVersionDialog instance={props.inst} open={versionOpen()} onClose={() => setVersionOpen(false)} />
      </Show>

      <Dialog
        open={repairOpen()}
        onClose={() => { if (!repair.isPending) setRepairOpen(false); }}
        title="修复游戏文件"
        description={`将校验 Minecraft ${props.inst.minecraftVersion} 的客户端、组件库、本地库与资源索引，并重新下载缺失或校验失败的部分。过程可能需要几分钟。`}
        size="sm"
        busy={repair.isPending}
        icon={<AppIcon name="build" size={19} />}
        actions={
          <>
            <Button variant="ghost" disabled={repair.isPending} onClick={() => setRepairOpen(false)}>取消</Button>
            <Button
              variant="primary"
              disabled={repair.isPending}
              loading={repair.isPending}
              onClick={() =>
                repair.mutate(undefined, {
                  onSuccess: (result) => {
                    setRepairOpen(false);
                    toast.success(`修复完成，重新下载 ${result.redownloadedLibraries} 个组件`);
                  },
                  onError: (err) => {
                    setRepairOpen(false);
                    toast.error(err instanceof Error ? err.message : "修复失败");
                  },
                })
              }
            >
              {repair.isPending ? "修复中…" : "开始修复"}
            </Button>
          </>
        }
      />

      <Confirm
        open={confirmDelete()}
        onClose={() => setConfirmDelete(false)}
        title={`删除实例「${props.inst.name}」？`}
        danger
        confirmText="删除"
        loading={deleteInstance.isPending}
        message="将永久删除该实例的本地游戏文件（含存档、配置、Mod 与资源包），此操作无法撤销。"
        onConfirm={() =>
          deleteInstance.mutate(props.inst.id, {
            onSuccess: () => {
              logStore.getState().remove(props.inst.id);
              props.onDeleted();
            },
            onError: (err) => toast.error(describeDeleteError(err)),
          })
        }
      />
    </div>
  );
}
