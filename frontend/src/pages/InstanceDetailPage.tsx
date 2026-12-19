import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { Chip } from "../ui";
import { Dialog } from "../ui";
import { DialogContent } from "../ui";
import { DialogTitle } from "../ui";
import { LinearProgress } from "../ui";
import { MenuItem } from "../ui";
import { Select } from "../ui";
import { Slider } from "../ui";
import { Switch } from "../ui";
import { Tab } from "../ui";
import { Tabs } from "../ui";
import { TextField } from "../ui";
import { Tooltip } from "../ui";
import { Typography } from "../ui";
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { A, useNavigate, useParams, useSearchParams } from "@solidjs/router";
import type { CrashDiagnosis, CrashIncidentResponse, CrashSeverity, InstanceDto } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { ConfirmDialog } from "../design-system/ConfirmDialog";
import { FormRow } from "../design-system/FormRow";
import { LoaderChip } from "../design-system/LoaderChip";
import { StateView } from "../design-system/StateView";
import { LogViewer } from "../components/LogViewer";
import { LaunchButton } from "../components/LaunchButton";
import { AccountChip } from "../components/AccountChip";
import { ContentListPanel } from "../components/ContentListPanel";
import { InstallProgressPanel } from "../components/InstallProgressPanel";
import { BackupPanel } from "../components/BackupPanel";
import { HealthCard } from "../components/HealthCard";
import { DiskUsagePanel } from "../components/DiskUsagePanel";
import { wsClient } from "../ws/wsClient";
import {
  useDeleteInstance,
  useInstance,
  useJavaRuntimes,
  useRepairInstance,
  useUpdateInstance,
} from "../hooks/queries";
import { previewLaunch, stopSession } from "../lib/actions";
import { fmtBytes, fmtDateTime, loaderLabel } from "../lib/format";
import { launchStore } from "../stores/launchStore";
import { logStore } from "../stores/logStore";
import { repairStore } from "../stores/repairStore";
import { toast } from "../stores/toastStore";

type DetailTab = "overview" | "mods" | "resourcepacks" | "log" | "settings";

function parseDetailTab(value: string | undefined): DetailTab {
  return value === "settings" || value === "log" || value === "mods" || value === "resourcepacks"
    ? value
    : "overview";
}

export function InstanceDetailPage() {
  const params = useParams();
  const id = () => params.id;
  const [searchParams] = useSearchParams<{ tab?: string }>();
  const navigate = useNavigate();
  const instance = useInstance(id);
  const [tab, setTab] = createSignal<DetailTab>(parseDetailTab(searchParams.tab));
  const [confirmDelete, setConfirmDelete] = createSignal(false);

  // Filter the WS event stream to this instance while the detail page is open.
  createEffect(() => {
    const instanceId = id();
    if (!instanceId) return;
    wsClient.subscribe(instanceId);
    onCleanup(() => wsClient.unsubscribe());
  });

  // Scroll to a deep link like `#backup` once its panel has rendered.
  createEffect(() => {
    tab();
    if (!window.location.hash) return;
    const el = document.getElementById(window.location.hash.slice(1));
    if (el) el.scrollIntoView({ behavior: "smooth" });
  });

  const deleteInstance = useDeleteInstance();
  const phase = launchStore((s) => (id() ? (s.byInstance[id()!]?.phase ?? "idle") : "idle"));
  const runningLike = createMemo(() =>
    ["running", "launching", "preparing", "downloading"].includes(phase()),
  );

  return (
    <Show
      when={id() && !instance.isPending}
      fallback={
        <Box sx={{ p: 3 }}>
          <Card sx={{ height: 160 }} />
        </Box>
      }
    >
      <Show
        when={instance.isError ? undefined : instance.data}
        fallback={
          <Box sx={{ p: 3, maxWidth: 900, mx: "auto" }}>
            <StateView loading={false} error={instance.error} onRetry={() => void instance.refetch()}>
              <></>
            </StateView>
          </Box>
        }
      >
        {(inst) => (
          <Box sx={{ p: 3, maxWidth: 1000, mx: "auto" }}>
            <Button
              component={A}
              href="/instances"
              size="small"
              startIcon={<AppIcon name="arrow_back" size={16} />}
              sx={{ mb: 1.5 }}
            >
              返回实例列表
            </Button>

            <Card sx={{ p: { xs: 2.5, md: 3.5 }, bgcolor: "surfaceContainerLow" }}>
              <Box
                sx={{
                  display: "flex",
                  gap: 2.5,
                  alignItems: { md: "center" },
                  flexDirection: { xs: "column", md: "row" },
                }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="h4">{inst().name}</Typography>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1, flexWrap: "wrap" }}>
                    <Chip size="small" label={`Minecraft ${inst().minecraftVersion}`} variant="outlined" />
                    <LoaderChip loader={inst().loader} version={inst().loaderVersion} />
                    <AccountChip instanceId={inst().id} />
                    <Chip size="small" variant="outlined" label={`${fmtBytes(inst().memoryMaxMb * 1024 * 1024)} 内存`} />
                    <Show when={runningLike()}>
                      <Chip size="small" color="success" label={phase() === "running" ? "运行中" : "准备中"} />
                    </Show>
                  </Box>
                </Box>
                <Box sx={{ display: "flex", gap: 0.75, alignItems: "center", flexShrink: 0 }}>
                  <Button
                    size="small"
                    aria-label="打开游戏目录"
                    startIcon={<AppIcon name="folder_open" size={18} />}
                    onClick={() => {
                      void window.launcher?.revealItem(inst().gameDir);
                    }}
                  >
                    目录
                  </Button>
                  <Show
                    when={runningLike() || phase() === "stopping"}
                    fallback={
                      <>
                        <Button
                          size="small"
                          variant="text"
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
                      size="small"
                      color="error"
                      variant="outlined"
                      onClick={() => void stopSession(inst().id)}
                      disabled={phase() === "stopping"}
                    >
                      停止游戏
                    </Button>
                  </Show>
                </Box>
              </Box>
              <Show when={phase() === "crashed"}>
                <AlertCrash instanceId={inst().id} />
              </Show>
            </Card>

            <Tabs value={tab()} onChange={(_e, v) => setTab(v as DetailTab)} sx={{ my: 2 }}>
              <Tab icon={<AppIcon name="info" size={17} />} iconPosition="start" label="概览" value="overview" />
              <Tab icon={<AppIcon name="extension" size={17} />} iconPosition="start" label="Mods" value="mods" />
              <Tab icon={<AppIcon name="grid_view" size={17} />} iconPosition="start" label="资源包" value="resourcepacks" />
              <Tab icon={<AppIcon name="terminal" size={17} />} iconPosition="start" label="日志" value="log" />
              <Tab icon={<AppIcon name="tune" size={17} />} iconPosition="start" label="设置" value="settings" />
            </Tabs>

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
                icon="grid_view"
                title="资源包"
                subtitle="纹理、音效与界面美化资源包"
                emptyHint="该实例尚未安装任何资源包"
              />
            </Show>
            <Show when={tab() === "log"}>
              <LogViewer instanceId={inst().id} />
            </Show>
            <Show when={tab() === "settings"}>
              <Show when={inst().id} keyed>
                {(instanceId) => {
                  void instanceId;
                  return <SettingsForm inst={inst()} onDeleted={() => navigate("/instances")} />;
                }}
              </Show>
            </Show>

            <ConfirmDialog
              open={confirmDelete()}
              onClose={() => setConfirmDelete(false)}
              title={`删除实例「${inst().name}」？`}
              danger
              confirmText="删除"
              loading={deleteInstance.isPending}
              message="将同时删除该实例的本地游戏文件（含存档与配置），此操作不可恢复。"
              onConfirm={() =>
                deleteInstance.mutate(inst().id, {
                  onSuccess: () => {
                    logStore.getState().remove(inst().id);
                    navigate("/instances");
                  },
                })
              }
            />
          </Box>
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
    <Box sx={{ mt: 2, p: 1.75, borderRadius: 2, bgcolor: "error.container", color: "error.onContainer" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, typography: "body2", fontWeight: 600 }}>
        <AppIcon name="report" size={18} filled />
        上次启动异常退出
      </Box>
      <Typography variant="caption" sx={{ display: "block", mt: 0.5, wordBreak: "break-all" }}>
        {crashReason() ?? "未知原因"}
      </Typography>
      <Show when={diagnosis()}>
        {(diag) => (
          <CrashDiagnosisPanel
            instanceId={props.instanceId}
            sessionId={sessionId() ?? null}
            diagnosis={diag()}
          />
        )}
      </Show>
    </Box>
  );
}

/** Severity tag colors shared by the panel. */
const SEVERITY_COLOR = {
  fatal: "error",
  warning: "warning",
  info: "info",
} as const;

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
      const bumped = Math.min(Math.max(inst.memoryMaxMb * 2, 2048), 16384);
      await updateInstance.mutateAsync({ memoryMaxMb: bumped });
      toast.success(`已将实例内存上调至 ${bumped} MB`);
    } catch {
      toast.error("内存调整失败");
    } finally {
      setFixing(false);
    }
  };

  const head = () => props.diagnosis.headline;
  const severityColor = () => SEVERITY_COLOR[head().severity] ?? "error";
  const extraFindings = createMemo(() =>
    props.diagnosis.findings.filter((f) => f.category !== head().category).slice(0, 3),
  );

  return (
    <Box sx={{ mt: 1.5, borderRadius: 1.5, bgcolor: "surfaceContainer", p: 1.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Chip size="small" color={severityColor()} label={severityLabel(head().severity)} />
        <Typography variant="subtitle2">{head().summary}</Typography>
        <Chip
          size="small"
          variant="outlined"
          label={props.diagnosis.exitCode.described}
          color={props.diagnosis.exitCode.severity === "fatal" ? "error" : "default"}
        />
        <Show when={head().autoFixable}>
          <Chip size="small" color="primary" variant="outlined" icon={<AppIcon name="auto_fix" size={14} />} label="可自动修复" />
        </Show>
      </Box>

      <Typography variant="body2" sx={{ mt: 1, opacity: 0.85 }}>
        {head().detail}
      </Typography>

      <Show when={head().suggestedFix}>
        <Typography variant="body2" sx={{ mt: 1 }}>
          <strong>建议：</strong> {head().suggestedFix}
        </Typography>
      </Show>

      <Show when={props.diagnosis.findings.length > 1}>
        <Box sx={{ mt: 1, display: "grid", gap: 0.5 }}>
          <For each={extraFindings()}>
            {(f) => (
              <Typography variant="caption" sx={{ display: "block", opacity: 0.8 }}>
                • {f.summary}
              </Typography>
            )}
          </For>
        </Box>
      </Show>

      <Show when={props.diagnosis.evidence.length > 0}>
        <Box
          component="pre"
          sx={{
            mt: 1.25,
            maxHeight: 120,
            overflow: "auto",
            m: 0,
            p: 1,
            borderRadius: 1,
            bgcolor: "surfaceContainerHigh",
            fontSize: 11,
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {props.diagnosis.evidence.slice(0, 8).join("\n")}
        </Box>
      </Show>

      <Box sx={{ mt: 1, display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Show when={head().autoFixable && head().category === "oom"}>
          <Button size="small" variant="contained" onClick={() => void applyFix()} disabled={fixing()}>
            {fixing() ? "处理中…" : "一键修复（增大内存）"}
          </Button>
        </Show>
        <Show when={props.sessionId}>
          <Button size="small" variant="outlined" onClick={() => void openReport()} disabled={reportLoading()}>
            查看完整报告
          </Button>
        </Show>
      </Box>

      <Dialog open={reportOpen()} onClose={() => setReportOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>崩溃速查</DialogTitle>
        <DialogContent>
          <Show when={reportLoading()}>
            <Typography variant="body2">读取中…</Typography>
          </Show>
          <Show when={report()?.crashReport}>
            {(crashReport) => (
              <Box
                component="pre"
                sx={{
                  m: 0,
                  p: 1.5,
                  borderRadius: 1.5,
                  bgcolor: "surfaceContainer",
                  fontSize: 12,
                  lineHeight: 1.6,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  maxHeight: "60vh",
                  overflow: "auto",
                }}
              >
                {crashReport()}
              </Box>
            )}
          </Show>
          <Show when={report() && !report()!.crashReport}>
            <Typography variant="body2">该会话没有生成详细报告文件。</Typography>
          </Show>
        </DialogContent>
      </Dialog>
    </Box>
  );
}

function severityLabel(sev: CrashSeverity): string {
  if (sev === "fatal") return "致命";
  if (sev === "warning") return "警告";
  return "提示";
}

function OverviewTab(props: { instanceId: string }) {
  const preflight = launchStore((s) => s.byInstance[props.instanceId]?.lastPreflight);
  const instance = useInstance(() => props.instanceId);
  return (
    <Show when={instance.data}>
      {(inst) => (
        <>
          <InstallProgressPanel instanceId={props.instanceId} />
          <Box sx={{ mt: 2.5 }}>
            <HealthCard instanceId={props.instanceId} scrollKey="health" />
          </Box>
          <Box sx={{ mt: 2.5 }}>
            <BackupPanel instanceId={props.instanceId} scrollKey="backup" />
          </Box>
          <Box sx={{ mt: 2.5 }}>
            <DiskUsagePanel instanceId={props.instanceId} scrollKey="disk" />
          </Box>
          <Card sx={{ mt: 2.5, p: 2.5 }}>
            <Box sx={{ mt: 0 }}>
              <Show when={preflight() && preflight()!.length > 0}>
                <>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    最近预检结果
                  </Typography>
                  <Box sx={{ mb: 2 }}>
                    <For each={preflight() ?? []}>
                      {(c) => (
                        <Chip
                          size="small"
                          sx={{ mr: 0.75, mb: 0.75 }}
                          color={c.ok ? "success" : "error"}
                          variant="outlined"
                          label={
                            <span style={{ display: "inline-flex", gap: "6px", "align-items": "center" }}>
                              <AppIcon name={c.ok ? "check_circle" : "cancel"} size={14} />
                              {`${c.name}${c.detail ? ` — ${c.detail}` : ""}`}
                            </span>
                          }
                        />
                      )}
                    </For>
                  </Box>
                </>
              </Show>
              <Box component="dl" sx={{ m: 0 }}>
                <FormRow label="游戏目录">
                  <DirPath path={inst().gameDir} />
                </FormRow>
                <FormRow label="版本信息">
                  <Typography variant="body2">
                    Minecraft {inst().minecraftVersion}
                    {inst().loader !== "vanilla"
                      ? ` · ${loaderLabel(inst().loader)}${inst().loaderVersion ? ` ${inst().loaderVersion}` : ""}`
                      : ""}
                  </Typography>
                </FormRow>
                <FormRow label="内存分配">
                  <Typography variant="body2">
                    最小 {inst().memoryMinMb ?? "-"} MB · 最大 {inst().memoryMaxMb} MB
                  </Typography>
                </FormRow>
                <FormRow label="窗口模式">
                  <Typography variant="body2">
                    {inst().fullscreen
                      ? "全屏"
                      : inst().width && inst().height
                        ? `${inst().width} × ${inst().height}`
                        : "默认尺寸"}
                  </Typography>
                </FormRow>
                <FormRow label="自动连接服务器">
                  <Typography variant="body2">{inst().serverIp ?? "未设置"}</Typography>
                </FormRow>
                <FormRow label="JVM 参数">
                  <Show
                    when={inst().jvmArgs.length > 0}
                    fallback={<Typography variant="body2">无自定义参数</Typography>}
                  >
                    <Box component="ul" sx={{ m: 0, pl: 2 }}>
                      <For each={inst().jvmArgs}>{(a) => <li>{a}</li>}</For>
                    </Box>
                  </Show>
                </FormRow>
                <FormRow label="创建时间">
                  <Typography variant="body2">{fmtDateTime(inst().createdAt)}</Typography>
                </FormRow>
              </Box>
            </Box>
          </Card>
        </>
      )}
    </Show>
  );
}

function DirPath(props: { path: string }) {
  return (
    <Tooltip title="点击复制路径">
      <Typography
        component="span"
        role="button"
        tabIndex={0}
        onKeyDown={(e: KeyboardEvent) => e.key === "Enter" && void window.launcher?.writeText(props.path)}
        onClick={() => void window.launcher?.writeText(props.path)}
        sx={{
          fontFamily: "monospace",
          cursor: "pointer",
          fontSize: 12.5,
          wordBreak: "break-all",
          "&:hover": { textDecoration: "underline" },
        }}
      >
        {props.path}
      </Typography>
    </Tooltip>
  );
}

interface SettingsFormProps {
  inst: InstanceDto;
  onDeleted: () => void;
}

function SettingsForm(props: SettingsFormProps) {
  const update = useUpdateInstance(() => props.inst.id);
  const java = useJavaRuntimes();
  const repair = useRepairInstance(() => props.inst.id);
  const repairProgress = repairStore((s) => s.active[props.inst.id]);
  const deleteInstance = useDeleteInstance();

  const [name, setName] = createSignal(props.inst.name);
  const [memory, setMemory] = createSignal(props.inst.memoryMaxMb);
  const [javaPath, setJavaPath] = createSignal(props.inst.javaPath ?? "");
  const [serverIp, setServerIp] = createSignal(props.inst.serverIp ?? "");
  const [fullscreen, setFullscreen] = createSignal(props.inst.fullscreen);
  const [width, setWidth] = createSignal(String(props.inst.width ?? ""));
  const [height, setHeight] = createSignal(String(props.inst.height ?? ""));
  const [jvmArgsText, setJvmArgsText] = createSignal(props.inst.jvmArgs.join("\n"));
  const [tags, setTags] = createSignal<string[]>(props.inst.tags);
  const [tagInput, setTagInput] = createSignal("");
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [repairOpen, setRepairOpen] = createSignal(false);

  const dirty = createMemo(
    () =>
      name() !== props.inst.name ||
      memory() !== props.inst.memoryMaxMb ||
      serverIp() !== (props.inst.serverIp ?? "") ||
      fullscreen() !== props.inst.fullscreen ||
      javaPath() !== (props.inst.javaPath ?? "") ||
      jvmArgsText() !== props.inst.jvmArgs.join("\n") ||
      width() !== String(props.inst.width ?? "") ||
      height() !== String(props.inst.height ?? "") ||
      tags().join("\v") !== props.inst.tags.join("\v"),
  );

  const applyTag = (t: string): void => {
    const cleaned = t.trim();
    if (cleaned && cleaned.length <= 32 && tags().length < 32 && !tags().includes(cleaned)) {
      setTags((prev) => [...prev, cleaned]);
    }
    setTagInput("");
  };

  const buildPatch = () => ({
    ...(name().trim() !== props.inst.name ? { name: name().trim() } : {}),
    memoryMaxMb: memory(),
    javaPath: javaPath(),
    serverIp: serverIp().trim() || undefined,
    fullscreen: fullscreen(),
    ...(width() !== "" && Number(width()) >= 320 ? { width: Number(width()) } : {}),
    ...(height() !== "" && Number(height()) >= 240 ? { height: Number(height()) } : {}),
    jvmArgs: jvmArgsText().split("\n").map((s) => s.trim()).filter(Boolean),
    tags: tags().map((t) => t.trim()).filter(Boolean),
  });

  const reset = (): void => {
    setName(props.inst.name);
    setMemory(props.inst.memoryMaxMb);
    setJavaPath(props.inst.javaPath ?? "");
    setServerIp(props.inst.serverIp ?? "");
    setFullscreen(props.inst.fullscreen);
    setWidth(String(props.inst.width ?? ""));
    setHeight(String(props.inst.height ?? ""));
    setJvmArgsText(props.inst.jvmArgs.join("\n"));
    setTags(props.inst.tags);
    setTagInput("");
  };

  return (
    <Card sx={{ p: 2.5 }}>
      <FormRow label="名称" htmlFor="st-name">
        <TextField id="st-name" size="small" fullWidth value={name()} onChange={(e) => setName(e.target.value)} />
      </FormRow>

      <FormRow label="标签" description="用标签归类实例，便于列表筛选与搜索">
        <Box>
          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 1, minHeight: 24 }}>
            <Show
              when={tags().length > 0}
              fallback={<Typography variant="body2" sx={{ color: "text.secondary" }}>暂无标签</Typography>}
            >
              <For each={tags()}>
                {(t) => (
                  <Chip
                    size="small"
                    variant="outlined"
                    icon={<AppIcon name="label" size={14} />}
                    label={t}
                    onDelete={() => setTags((prev) => prev.filter((x) => x !== t))}
                  />
                )}
              </For>
            </Show>
          </Box>
          <Box
            onKeyDown={(e: KeyboardEvent) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyTag(tagInput());
              }
            }}
          >
            <TextField
              size="small"
              fullWidth
              placeholder="输入标签后按回车添加（单个不超过 32 字符，最多 32 个）"
              value={tagInput()}
              onChange={(e) => setTagInput(e.target.value)}
              inputProps={{ maxLength: 32 }}
            />
          </Box>
        </Box>
      </FormRow>

      <FormRow label="版本与加载器" description="如需更换，建议新建实例以避免文件冲突">
        <Chip
          size="small"
          variant="outlined"
          label={`Minecraft ${props.inst.minecraftVersion} · ${loaderLabel(props.inst.loader)}`}
        />
      </FormRow>

      <FormRow label="最大内存" description={`${memory()} MB`}>
        <Slider
          value={memory()}
          onChange={(_e, v) => setMemory(v)}
          min={512}
          max={8192}
          step={256}
          marks={[
            { value: 1024, label: "1G" },
            { value: 4096, label: "4G" },
            { value: 8192, label: "8G" },
          ]}
          valueLabelDisplay="auto"
        />
      </FormRow>

      <FormRow label="Java 运行时" htmlFor="st-java">
        <Select<string>
          id="st-java"
          size="small"
          fullWidth
          value={javaPath()}
          onChange={(e) => setJavaPath(e.target.value)}
        >
          <MenuItem value="">自动选择（按版本要求）</MenuItem>
          <For each={java.data ?? []}>
            {(rt) => (
              <MenuItem value={rt.path} disabled={rt.available === false}>
                Java {rt.majorVersion} · {rt.architecture}
                {rt.vendor ? ` · ${rt.vendor}` : ""}
                {rt.available === false ? " · 不可用" : ""}
              </MenuItem>
            )}
          </For>
        </Select>
      </FormRow>

      <FormRow label="窗口尺寸">
        <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
          <TextField
            size="small"
            type="number"
            placeholder="宽"
            value={width()}
            onChange={(e) => setWidth(e.target.value)}
            inputProps={{ min: 320, max: 16384 }}
            sx={{ width: 110 }}
            aria-label="窗口宽度"
          />
          ×
          <TextField
            size="small"
            type="number"
            placeholder="高"
            value={height()}
            onChange={(e) => setHeight(e.target.value)}
            inputProps={{ min: 240, max: 16384 }}
            sx={{ width: 110 }}
            aria-label="窗口高度"
          />
          <Box sx={{ ml: 1, display: "flex", alignItems: "center", gap: 0.5 }}>
            <Switch
              size="small"
              checked={fullscreen()}
              onChange={(_e: Event, checked: boolean) => setFullscreen(checked)}
              inputProps={{ "aria-label": "全屏启动" }}
            />
            全屏
          </Box>
        </Box>
      </FormRow>

      <FormRow label="自动连接服务器">
        <TextField
          size="small"
          fullWidth
          placeholder="留空则不自动连接"
          value={serverIp()}
          onChange={(e) => setServerIp(e.target.value)}
        />
      </FormRow>

      <FormRow label="额外 JVM 参数" description="每行一条，例如 -XX:+UseG1GC">
        <TextField
          size="small"
          multiline
          rows={3}
          fullWidth
          value={jvmArgsText()}
          onChange={(e) => setJvmArgsText(e.target.value)}
        />
      </FormRow>

      <Box sx={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 1, mt: 1.5 }}>
        <Show when={dirty()}>
          <Typography variant="caption" sx={{ color: "warning.main" }}>
            有未保存的更改
          </Typography>
        </Show>
        <Button disabled={!dirty() || update.isPending} onClick={reset}>
          放弃
        </Button>
        <Button
          variant="contained"
          disabled={!dirty() || update.isPending}
          onClick={() =>
            update.mutate(buildPatch(), {
              onSuccess: () => toast.success("设置已保存"),
              onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
            })
          }
        >
          保存更改
        </Button>
      </Box>

      <Box sx={{ mt: 3, pt: 2.5, borderTop: 1, borderColor: "divider", display: "flex", alignItems: "center", gap: 1.5 }}>
        <AppIcon name="healing" size={20} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            修复游戏文件
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            校验并重新下载缺失或损坏的库、资源与本地库
          </Typography>
          <Show when={repair.isPending && repairProgress()}>
            {(progress) => (
              <Box sx={{ mt: 1 }}>
                <LinearProgress
                  variant={progress().total > 0 ? "determinate" : "indeterminate"}
                  value={
                    progress().total > 0
                      ? Math.round((progress().current / progress().total) * 100)
                      : undefined
                  }
                />
                <Typography variant="caption" sx={{ color: "text.secondary", mt: 0.5, display: "block" }}>
                  {progress().stage} {progress().current}/{progress().total}
                </Typography>
              </Box>
            )}
          </Show>
        </Box>
        <Button
          variant="outlined"
          disabled={repair.isPending}
          startIcon={<AppIcon name="build" size={16} />}
          onClick={() => setRepairOpen(true)}
        >
          修复
        </Button>
      </Box>

      <Box sx={{ mt: 2.5, pt: 2.5, borderTop: 1, borderColor: "divider", display: "flex", alignItems: "center", gap: 1.5 }}>
        <AppIcon name="delete_forever" size={20} />
        <Box sx={{ flex: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            删除此实例
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            仅从启动器移除，不会删除磁盘上的存档与文件
          </Typography>
        </Box>
        <Button variant="outlined" color="error" onClick={() => setConfirmDelete(true)}>
          删除
        </Button>
      </Box>

      <Dialog
        open={repairOpen()}
        onClose={() => !repair.isPending && setRepairOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>修复游戏文件</DialogTitle>
        <DialogContent sx={{ pb: 1 }}>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            将校验 Minecraft {props.inst.minecraftVersion} 的客户端、组件库、本地库与资源索引，并重新下载缺失或校验失败的部分。过程可能需要几分钟。
          </Typography>
        </DialogContent>
        <Box sx={{ px: 3, pb: 2.5, display: "flex", justifyContent: "flex-end", gap: 1 }}>
          <Button onClick={() => setRepairOpen(false)} disabled={repair.isPending}>
            取消
          </Button>
          <Button
            variant="contained"
            disabled={repair.isPending}
            onClick={() =>
              repair.mutate(undefined, {
                onSuccess: (r) => {
                  setRepairOpen(false);
                  toast.success(`修复完成，重新下载 ${r.redownloadedLibraries} 个组件`);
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
        </Box>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete()}
        onClose={() => setConfirmDelete(false)}
        title={`删除实例「${props.inst.name}」？`}
        danger
        confirmText="删除"
        loading={deleteInstance.isPending}
        message="将同时删除该实例的本地游戏文件（含存档与配置），此操作不可恢复。"
        onConfirm={() =>
          deleteInstance.mutate(props.inst.id, {
            onSuccess: () => {
              logStore.getState().remove(props.inst.id);
              props.onDeleted();
            },
          })
        }
      />
    </Card>
  );
}
