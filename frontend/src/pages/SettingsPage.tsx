import { For, Show, createEffect, createMemo, createSignal, type JSX } from "solid-js";
import { usePageActive, usePageSearchParams } from "../layout/KeepAlivePages";
import { AppIcon } from "../design-system/AppIcon";
import { useSaveSettings, useSettings, useSystemMemory } from "../hooks/queries";
import { JavaRuntimePanel } from "../components/JavaRuntimePanel";
import { MemoryStatusCard } from "../components/MemoryStatusCard";
import { formatMemoryMb, sliderMarks, sliderMaxMb } from "../lib/memory";
import { toast } from "../stores/toastStore";
import { ACCENTS, workspaceStore } from "../stores/workspaceStore";
import { downloadText } from "../lib/toolkit";
import { uiStore, type ThemeMode, type MotionPreference } from "../stores/uiStore";
import { APP_VERSION } from "../theme/tokens";
import type { SettingsPayload } from "../api/types";
import { appApi } from "../api/launcherApi";
import { SystemLogPanel } from "../components/SystemLogPanel";
import { OfficialMore } from "../features/OfficialGroup";
import { DiskUsagePanel } from "../features/OfficialPanels";
import {
  Badge,
  Button,
  Confirm,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Switch,
  TextArea,
  TextInput,
} from "../fabrickit";

const SECTIONS = [
  { key: "general", icon: "settings", label: "常规", hint: "内存与默认值" },
  { key: "appearance", icon: "palette", label: "外观", hint: "主题与动态效果" },
  { key: "workspace", icon: "group", label: "工作区", hint: "集合与本地备份" },
  { key: "java", icon: "coffee", label: "Java", hint: "运行时与扫描" },
  { key: "about", icon: "info", label: "关于", hint: "版本与更新" },
  { key: "downloads", icon: "download", label: "下载", hint: "并发与镜像" },
  { key: "advanced", icon: "code", label: "高级", hint: "全局 JVM 参数" },
  { key: "logs", icon: "article", label: "日志", hint: "客户端日志" },
  { key: "utilities", icon: "handyman", label: "实用工具", hint: "换算、哈希与目录" },
] as const;

type SettingsTab = (typeof SECTIONS)[number]["key"];

function parseTab(raw: string | undefined): SettingsTab {
  return SECTIONS.some((section) => section.key === raw) ? (raw as SettingsTab) : "general";
}

export function SettingsPage() {
  const settings = useSettings();
  const systemMemory = useSystemMemory();
  const pageActive = usePageActive();
  const save = useSaveSettings();
  const [memory, setMemory] = createSignal<number>(2048);
  const [memoryAuto, setMemoryAuto] = createSignal(false);
  const memoryMax = createMemo(() => sliderMaxMb(systemMemory.data?.totalMemMb, memory()));
  const [concurrency, setConcurrency] = createSignal<number>(8);
  const [jvmArgsText, setJvmArgsText] = createSignal("");
  const [mirrorMode, setMirrorMode] = createSignal<SettingsPayload["mirrorMode"]>("auto");
  const [customMirrorBase, setCustomMirrorBase] = createSignal("");
  const [microsoftClientId, setMicrosoftClientId] = createSignal("");
  const [speedLimit, setSpeedLimit] = createSignal(0);
  const [httpProxy, setHttpProxy] = createSignal("");
  const [dirty, setDirty] = createSignal(false);
  const [searchParams, setSearchParams] = usePageSearchParams<{ tab?: string }>();
  const active = createMemo(() => parseTab(typeof searchParams.tab === "string" ? searchParams.tab : undefined));

  createEffect(() => {
    const data = settings.data;
    if (!data) return;
    setMemory(data.defaultMemoryMaxMb ?? 2048);
    setMemoryAuto(data.memoryAuto === true);
    setConcurrency(data.downloadConcurrency ?? 8);
    setJvmArgsText((data.extraJvmArgs ?? []).join("\n"));
    setMirrorMode(data.mirrorMode ?? "auto");
    setCustomMirrorBase(data.customMirrorBase ?? "");
    setMicrosoftClientId(data.microsoftClientId ?? "");
    setSpeedLimit(data.downloadSpeedLimitKBps ?? 0);
    setHttpProxy(data.httpProxy ?? "");
    setDirty(false);
  });

  const markDirty = (): void => { setDirty(true); };

  const saveAll = (): void => {
    save.mutate(
      {
        defaultMemoryMaxMb: memory(),
        memoryAuto: memoryAuto(),
        downloadConcurrency: concurrency(),
        extraJvmArgs: jvmArgsText().split("\n").map((s) => s.trim()).filter(Boolean),
        mirrorMode: mirrorMode(),
        customMirrorBase: customMirrorBase().trim() ? customMirrorBase().trim() : null,
        microsoftClientId: microsoftClientId().trim() ? microsoftClientId().trim() : null,
        downloadSpeedLimitKBps: speedLimit(),
        httpProxy: httpProxy().trim() ? httpProxy().trim() : null,
      },
      {
        onSuccess: () => {
          toast.success("设置已保存");
          setDirty(false);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "保存失败"),
      },
    );
  };

  const goTo = (key: SettingsTab): void => {
    setSearchParams({ tab: key === "general" ? undefined : key }, { replace: true });
  };

  return (
    <div class="fabric-page page page--settings" data-dirty={dirty() || undefined}>
      <PageHeader
        eyebrow="偏好"
        title="设置"
        description="启动器偏好保存在本机；实例级设置请在实例详情中调整。"
        meta={
          <span class="page-meta">
            <strong>v{APP_VERSION}</strong>
            <span class="home-hero__dot" />
            {dirty() ? "有未保存的更改" : "所有更改已保存"}
          </span>
        }
      />

      <div class="settings-layout">
        <aside class="settings-nav">
          <nav aria-label="设置分区">
            <For each={SECTIONS}>
              {(section) => (
                <button
                  type="button"
                  class="settings-nav__item"
                  aria-current={active() === section.key ? "true" : undefined}
                  onClick={() => goTo(section.key)}
                >
                  <span class="settings-nav__icon"><AppIcon name={section.icon} size={16} /></span>
                  <span class="settings-nav__text">
                    <span>{section.label}</span>
                    <small>{section.hint}</small>
                  </span>
                  <Show when={active() === section.key}><span class="settings-nav__mark" /></Show>
                </button>
              )}
            </For>
          </nav>
          <div class="settings-nav__foot">
            <span class="settings-nav__brand">flu launcher</span>
            <span>v{APP_VERSION}</span>
          </div>
        </aside>

        <div class="settings-content">
          <Show when={settings.isLoading}>
            <div class="fk-card settings-skeleton">
              <Skeleton width="28%" height={14} />
              <Skeleton width="100%" height={38} radius={10} />
              <Skeleton width="100%" height={38} radius={10} />
            </div>
          </Show>

          <Show when={active() === "general"}>
            <Section id="sec-general" icon="settings" title="常规" hint="新建实例与默认资源分配">
              <MemoryStatusCard
                snapshot={systemMemory.data}
                auto={memoryAuto()}
                recommendedMb={systemMemory.data?.recommendedMb}
                reason={systemMemory.data?.reason}
              />
              <Row label="自动分配内存" description="开启后启动时按本机可用内存、游戏版本、加载器和模组数量计算堆大小，接近 PCL / Prism 的自动做法。">
                <Switch
                  checked={memoryAuto()}
                  onChange={(value) => { setMemoryAuto(value); markDirty(); }}
                  label={memoryAuto() ? "已开启" : "手动指定"}
                />
              </Row>
              <Row label="默认最大内存" description={memoryAuto() ? "自动模式下该值只作为关闭自动分配后的回退值。" : "新建实例时的默认内存分配，可在实例设置中覆盖。滑杆上限按本机内存计算，不再固定为 8 GB。"}>
                <div class="set-slider">
                  <Slider
                    value={memory()}
                    onChange={(value) => { setMemory(value); markDirty(); }}
                    min={512}
                    max={memoryMax()}
                    step={256}
                    disabled={memoryAuto()}
                    format={formatMemoryMb}
                    marks={sliderMarks(memoryMax())}
                  />
                </div>
              </Row>
            </Section>
          </Show>

          <Show when={active() === "appearance"}>
            <AppearanceSection />
            <OfficialMore page="settings-appearance" label="外观工具" />
          </Show>
          <Show when={active() === "workspace"}><WorkspaceSection /></Show>

          <Show when={active() === "java"}>
            <Section id="sec-java" icon="coffee" title="Java 运行时" hint="查看版本、下载 Temurin、设为默认或手动添加路径">
              <JavaRuntimePanel />
            </Section>
            <OfficialMore page="settings-java" label="Java 工具" />
          </Show>

          <Show when={active() === "about"}>
            <AboutSection />
            <OfficialMore page="settings-about" label="版本工具" />
          </Show>

          <Show when={active() === "downloads"}>
            <Section id="sec-downloads" icon="download" title="下载" hint="并发连接与资源镜像">
              <Row label="下载限速" description="0 表示不限速。限制会作用到后续下载的数据块。">
                <div class="set-slider">
                  <Slider
                    value={speedLimit()}
                    onChange={(value) => { setSpeedLimit(value); markDirty(); }}
                    min={0}
                    max={10240}
                    step={128}
                    format={(value) => value === 0 ? "不限速" : `${value} KB/s`}
                    marks={[0, 1024, 4096, 10240]}
                  />
                </div>
              </Row>
              <Row label="HTTP 代理" description="填写后，启动器后续网络请求会带上该代理。留空表示直连。" wide>
                <TextInput
                  fullWidth
                  value={httpProxy()}
                  onInput={(event) => { setHttpProxy(event.currentTarget.value); markDirty(); }}
                  placeholder="http://127.0.0.1:7890"
                  aria-label="HTTP 代理"
                />
              </Row>
              <Row label="并发下载数" description="同时进行的文件下载数量；过高可能占用更多带宽。">
                <div class="set-slider">
                  <Slider
                    value={concurrency()}
                    onChange={(value) => { setConcurrency(value); markDirty(); }}
                    min={1}
                    max={64}
                    step={1}
                    format={(value) => `${value} 个连接`}
                    marks={[1, 16, 32, 64]}
                  />
                </div>
              </Row>
              <Row label="镜像源" description="选择版本清单、资源索引与库文件的上游来源；自动模式优先官方并回退镜像。">
                <Select
                  class="set-select"
                  value={mirrorMode()}
                  onChange={(value) => { setMirrorMode(value as SettingsPayload["mirrorMode"]); markDirty(); }}
                  ariaLabel="镜像源"
                  options={[
                    { value: "auto", label: "自动（官方优先，镜像回退）", icon: <AppIcon name="swap_horiz" size={15} /> },
                    { value: "official", label: "官方源", icon: <AppIcon name="public" size={15} /> },
                    { value: "bmclapi", label: "BMCLAPI 镜像（国内加速）", icon: <AppIcon name="cloud_download" size={15} /> },
                    { value: "custom", label: "自定义上游", icon: <AppIcon name="link" size={15} /> },
                  ]}
                />
              </Row>
              <Show when={mirrorMode() === "custom"}>
                <Row label="自定义上游地址" description="填写 HTTPS 镜像根地址，路径布局与 BMCLAPI 相同；失败时回退官方源。" wide>
                  <TextInput
                    fullWidth
                    value={customMirrorBase()}
                    onInput={(event) => { setCustomMirrorBase(event.currentTarget.value); markDirty(); }}
                    placeholder="https://mirror.example.com"
                    aria-label="自定义上游地址"
                  />
                </Row>
              </Show>
            </Section>
            <OfficialMore page="settings-downloads" label="下载源工具" />
          </Show>

          <Show when={active() === "advanced"}>
            <Section id="sec-advanced" icon="code" title="高级" hint="附加到所有实例的启动参数">
              <Row label="微软 Client ID" description="留空使用启动器默认应用。填写自己的 Azure 应用 ID 后，微软正版登录会改用该应用。" wide>
                <TextInput
                  fullWidth
                  value={microsoftClientId()}
                  onInput={(event) => { setMicrosoftClientId(event.currentTarget.value); markDirty(); }}
                  placeholder="例如 00000000-0000-0000-0000-000000000000"
                  aria-label="微软 Client ID"
                />
              </Row>
              <Row label="全局 JVM 参数" description="每行一条，追加到所有实例的启动命令；不覆盖实例级参数。" wide>
                <TextArea
                  rows={4}
                  fullWidth
                  value={jvmArgsText()}
                  onInput={(event) => { setJvmArgsText(event.currentTarget.value); markDirty(); }}
                  placeholder="-XX:+UseG1GC"
                  class="set-jvm"
                />
              </Row>
            </Section>
          </Show>

          <Show when={active() === "logs" && pageActive()}>
            <Section id="sec-logs" icon="article" title="客户端日志" hint="后端运行日志的实时视图">
              <SystemLogPanel />
            </Section>
            <OfficialMore page="settings-logs" label="诊断工具" />
          </Show>

          <Show when={active() === "utilities"}>
            <OfficialMore page="settings-utilities" label="实用工具" />
          </Show>

          <Show when={active() === "general"}>
            <DiskUsagePanel />
            <OfficialMore page="settings-general" label="常规工具" />
          </Show>
        </div>
      </div>

      <Show when={dirty()}>
        <div class="settings-savebar" role="status">
          <span class="settings-savebar__dot" />
          <span class="settings-savebar__text">有未保存的更改</span>
          <Button size="sm" variant="ghost" onClick={() => settings.refetch()}>放弃</Button>
          <Button size="sm" variant="primary" disabled={save.isPending} loading={save.isPending} onClick={saveAll}>
            {save.isPending ? "保存中…" : "保存设置"}
          </Button>
        </div>
      </Show>
    </div>
  );
}

function Section(props: { id: string; icon: string; title: string; hint?: string; children: JSX.Element }) {
  return (
    <section id={props.id} class="fk-card set-section" aria-label={props.title}>
      <header class="set-section__head">
        <span class="set-section__icon"><AppIcon name={props.icon} size={17} /></span>
        <div>
          <h2>{props.title}</h2>
          <Show when={props.hint}><p>{props.hint}</p></Show>
        </div>
      </header>
      <div class="set-section__body">{props.children}</div>
    </section>
  );
}

function Row(props: { label: string; description?: string; wide?: boolean; children: JSX.Element }) {
  return (
    <div class="set-row" data-wide={props.wide || undefined}>
      <div class="set-row__text">
        <h3>{props.label}</h3>
        <Show when={props.description}><p>{props.description}</p></Show>
      </div>
      <div class="set-row__control">{props.children}</div>
    </div>
  );
}

function AboutSection() {
  const [result, setResult] = createSignal<Awaited<ReturnType<typeof appApi.updateCheck>> | null>(null);
  const [checking, setChecking] = createSignal(false);
  const [installing, setInstalling] = createSignal(false);

  const run = (force: boolean): void => {
    setChecking(true);
    appApi
      .updateCheck(force)
      .then((r) => { setResult(r); if (r.latestVersion === null) toast.error("检查更新失败：未配置更新源或网络不可用"); })
      .catch(() => toast.error("检查更新失败"))
      .finally(() => setChecking(false));
  };

  const install = async (): Promise<void> => {
    const current = result();
    if (!current?.downloadUrl || !window.launcher?.downloadUpdate || !window.launcher.installUpdate) {
      if (current?.releaseUrl) void window.launcher?.openExternal(current.releaseUrl);
      return;
    }
    setInstalling(true);
    try {
      const file = await window.launcher.downloadUpdate(current.downloadUrl, current.assetName);
      await window.launcher.installUpdate(file);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "下载更新失败");
      setInstalling(false);
    }
  };

  return (
    <Section id="sec-about" icon="info" title="关于" hint="当前版本与可用更新">
      <Row label="当前版本" description={`flu launcher v${APP_VERSION}`}>
        <div class="about-actions">
          <Button size="sm" variant="soft" loading={checking()} onClick={() => run(true)}>
            检查更新
          </Button>
        </div>
      </Row>
      <Show when={result()?.latestVersion}>
        {(latest) => (
          <Row
            label={result()!.updateAvailable ? `发现新版本 v${latest()}` : `已是最新版本（上游 v${latest()}）`}
            description={
              result()!.updateAvailable
                ? `发布于 ${result()!.publishedAt?.slice(0, 10) ?? "未知日期"}。可以下载安装程序完成更新。`
                : "当前已是上游最新发布版本。"
            }
          >
            <Show when={result()!.updateAvailable && (result()!.downloadUrl || result()!.releaseUrl)}>
              <Button size="sm" variant="primary" loading={installing()} onClick={() => void install()}>
                {window.launcher?.downloadUpdate ? "下载并安装" : "前往发布页"}
              </Button>
            </Show>
          </Row>
        )}
      </Show>
    </Section>
  );
}

function AppearanceSection() {
  const mode = uiStore((s) => s.mode);
  const setMode = uiStore((s) => s.setMode);
  const motionPreference = uiStore((s) => s.motionPreference);
  const setMotionPreference = uiStore((s) => s.setMotionPreference);
  const options: Array<{ value: ThemeMode; icon: string; label: string }> = [
    { value: "system", icon: "brightness_auto", label: "跟随系统" },
    { value: "light", icon: "light_mode", label: "浅色" },
    { value: "dark", icon: "dark_mode", label: "深色" },
  ];

  return (
    <Section id="sec-appearance" icon="palette" title="外观" hint="主题与动态效果，偏好保存在本机">
      <Row label="主题模式" description="立即生效，并同步到标题栏与系统窗口。">
        <div class="theme-picker" role="group" aria-label="主题模式">
          <For each={options}>
            {(option) => (
              <button
                type="button"
                class="theme-option"
                data-theme-option={option.value}
                aria-pressed={mode() === option.value}
                onClick={() => setMode(option.value)}
              >
                <span class="theme-option__swatch" aria-hidden="true" />
                <span class="theme-option__label"><AppIcon name={option.icon} size={14} />{option.label}</span>
                <Show when={mode() === option.value}><AppIcon name="check" size={13} class="theme-option__check" /></Show>
              </button>
            )}
          </For>
        </div>
      </Row>
      <Row label="动态效果" description="控制页面切换、列表与弹窗动画；系统的减少动态效果设置优先。">
        <Select
          class="set-select set-select--motion"
          value={motionPreference()}
          onChange={(value) => setMotionPreference(value as MotionPreference)}
          ariaLabel="动态效果"
          options={[
            { value: "full", label: "完整" },
            { value: "balanced", label: "平衡（默认）" },
            { value: "reduced", label: "减少" },
            { value: "off", label: "关闭" },
          ]}
        />
      </Row>
      <AppearanceExtras />
    </Section>
  );
}

function AppearanceExtras() {
  const density = workspaceStore((state) => state.density);
  const accent = workspaceStore((state) => state.accent);
  const contrast = workspaceStore((state) => state.contrast);
  const showHints = workspaceStore((state) => state.showHints);
  return (
    <>
      <Row label="界面密度" description="紧凑模式缩小卡片、表格与行距，一屏展示更多内容。">
        <Segmented
          value={density()}
          onChange={(value) => workspaceStore.getState().setDensity(value as "comfortable" | "compact")}
          ariaLabel="界面密度"
          size="sm"
          options={[
            { value: "comfortable", label: "舒适" },
            { value: "compact", label: "紧凑" },
          ]}
        />
      </Row>
      <Row label="强调色" description="影响选中态、进度条与关键图标；深浅主题各有适配。">
        <div class="accent-picker" role="group" aria-label="强调色">
          <For each={ACCENTS}>
            {(option) => (
              <button
                type="button"
                class="accent-swatch"
                data-accent={option.id}
                data-active={accent() === option.id || undefined}
                aria-label={option.label}
                aria-pressed={accent() === option.id}
                title={option.hint}
                onClick={() => workspaceStore.getState().setAccent(option.id)}
              >
                <span style={{ background: option.swatch }} />
                {option.label}
              </button>
            )}
          </For>
        </div>
      </Row>
      <Row label="高对比度" description="加深次级文字与分隔线，适合低亮度屏幕或强环境光。">
        <Switch
          checked={contrast() === "high"}
          onChange={(checked) => workspaceStore.getState().setContrast(checked ? "high" : "normal")}
          label="启用高对比度"
        />
      </Row>
      <Row label="界面提示" description="在工具栏与空状态中显示解释性副标题。">
        <Switch
          checked={showHints()}
          onChange={(checked) => workspaceStore.getState().setShowHints(checked)}
          label="显示提示文案"
        />
      </Row>
    </>
  );
}

function WorkspaceSection() {
  const [importing, setImporting] = createSignal(false);
  const [confirmReset, setConfirmReset] = createSignal(false);
  let fileInput: HTMLInputElement | undefined;
  const collections = workspaceStore((state) => state.collections);
  const presets = workspaceStore((state) => state.presets);
  const notes = workspaceStore((state) => state.notes);

  const exportAll = (): void => {
    downloadText("flu-workspace.json", workspaceStore.getState().exportWorkspace(), "application/json");
    toast.success("工作区已导出");
  };

  const importFile = (file: File | undefined): void => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ok = workspaceStore.getState().importWorkspace(String(reader.result ?? ""));
      setImporting(false);
      if (ok) toast.success("工作区已导入，刷新后完全生效");
      else toast.error("无法解析工作区文件");
    };
    reader.onerror = () => { setImporting(false); toast.error("读取文件失败"); };
    reader.readAsText(file);
  };

  return (
    <Section id="sec-workspace" icon="group" title="工作区" hint="集合、备注、市场收藏与 JVM 预设的本地备份">
      <Row label="本地数据" description="这些数据不写入后端；换机或重装前建议导出。">
        <div class="workspace-summary">
          <Badge size="sm" tone="outline">{collections().length} 个集合</Badge>
          <Badge size="sm" tone="outline">{Object.keys(notes()).length} 条备注</Badge>
          <Badge size="sm" tone="outline">{presets().filter((preset) => !preset.builtIn).length} 个自定义预设</Badge>
        </div>
      </Row>
      <Row label="备份与恢复" description="导出为 JSON，或在另一台机器导入后继续使用。">
        <div class="workspace-actions">
          <Button size="sm" variant="soft" icon={<AppIcon name="download" size={14} />} onClick={exportAll}>导出工作区</Button>
          <Button size="sm" variant="ghost" icon={<AppIcon name="upload_file" size={14} />} onClick={() => setImporting(true)}>导入</Button>
          <Button size="sm" variant="ghost" icon={<AppIcon name="restore" size={14} />} onClick={() => setConfirmReset(true)}>重置</Button>
        </div>
      </Row>
      <Show when={importing()}>
        <div class="workspace-import">
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            class="sr-only"
            onChange={(event) => importFile(event.currentTarget.files?.[0])}
          />
          <p>选择之前导出的 <code>flu-workspace.json</code>。导入会替换现有集合、备注、收藏与自定义预设。</p>
          <div class="workspace-actions">
            <Button size="sm" variant="primary" onClick={() => fileInput?.click()}>选择文件</Button>
            <Button size="sm" variant="ghost" onClick={() => setImporting(false)}>取消</Button>
          </div>
        </div>
      </Show>
      <Confirm
        open={confirmReset()}
        onClose={() => setConfirmReset(false)}
        title="重置本地工作区？"
        message={<p>集合、备注、市场收藏与自定义 JVM 预设都会被清除；不会影响实例、账户或后端设置。</p>}
        danger
        confirmText="重置"
        onConfirm={() => {
          workspaceStore.getState().resetWorkspace();
          setConfirmReset(false);
          toast.success("本地工作区已重置");
        }}
      />
    </Section>
  );
}

