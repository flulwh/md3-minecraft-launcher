import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { useSearchParams } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { useJavaRuntimes, useJavaScan, useJavaAdd, useJavaRemove, useSaveSettings, useSettings } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { ACCENTS, workspaceStore } from "../stores/workspaceStore";
import { downloadText } from "../lib/toolkit";
import { uiStore, type ThemeMode, type MotionPreference } from "../stores/uiStore";
import { APP_VERSION } from "../theme/tokens";
import { useMotionPreferences } from "../motion";
import type { SettingsPayload } from "../api/types";
import { appApi } from "../api/launcherApi";
import { SystemLogPanel } from "../components/SystemLogPanel";
import {
  Badge,
  Button,
  Confirm,
  EmptyState,
  IconButton,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Switch,
  TextArea,
  TextInput,
  Tip,
} from "../fabrickit";

const SECTIONS = [
  { key: "general", icon: "settings", label: "常规", hint: "内存与默认值" },
  { key: "appearance", icon: "palette", label: "外观", hint: "主题与动态效果" },
  { key: "workspace", icon: "group", label: "工作区", hint: "集合与本地备份" },
  { key: "java", icon: "coffee", label: "Java", hint: "运行时与扫描" },
  { key: "downloads", icon: "download", label: "下载", hint: "并发与镜像" },
  { key: "advanced", icon: "code", label: "高级", hint: "全局 JVM 参数" },
  { key: "logs", icon: "article", label: "日志", hint: "客户端日志" },
] as const;

export function SettingsPage() {
  const motion = useMotionPreferences();
  const settings = useSettings();
  const save = useSaveSettings();
  const [memory, setMemory] = createSignal<number>(2048);
  const [concurrency, setConcurrency] = createSignal<number>(8);
  const [jvmArgsText, setJvmArgsText] = createSignal("");
  const [mirrorMode, setMirrorMode] = createSignal<SettingsPayload["mirrorMode"]>("auto");
  const [customMirrorBase, setCustomMirrorBase] = createSignal("");
  const [dirty, setDirty] = createSignal(false);
  const [active, setActive] = createSignal<string>("general");
  const [searchParams, setSearchParams] = useSearchParams<{ tab?: string }>();
  const sectionKeys = SECTIONS.map((section) => section.key) as readonly string[];

  createEffect(() => {
    const data = settings.data;
    if (!data) return;
    setMemory(data.defaultMemoryMaxMb ?? 2048);
    setConcurrency(data.downloadConcurrency ?? 8);
    setJvmArgsText((data.extraJvmArgs ?? []).join("\n"));
    setMirrorMode(data.mirrorMode ?? "auto");
    setCustomMirrorBase(data.customMirrorBase ?? "");
    setDirty(false);
  });

  onMount(() => {
    const initial = searchParams.tab;
    if (initial && sectionKeys.includes(initial)) {
      // Deep links (`/settings?tab=java`) should land on the section, not the top of the page.
      requestAnimationFrame(() => {
        document.getElementById(`sec-${initial}`)?.scrollIntoView({ block: "start" });
        setActive(initial);
      });
    }
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible?.target.id) setActive(visible.target.id.replace("sec-", ""));
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: 0 },
    );
    for (const section of SECTIONS) {
      const el = document.getElementById(`sec-${section.key}`);
      if (el) observer.observe(el);
    }
    onCleanup(() => observer.disconnect());
  });

  const markDirty = (): void => { setDirty(true); };

  const saveAll = (): void => {
    save.mutate(
      {
        defaultMemoryMaxMb: memory(),
        downloadConcurrency: concurrency(),
        extraJvmArgs: jvmArgsText().split("\n").map((s) => s.trim()).filter(Boolean),
        mirrorMode: mirrorMode(),
        customMirrorBase: customMirrorBase().trim() ? customMirrorBase().trim() : null,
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

  const goTo = (key: string): void => {
    document.getElementById(`sec-${key}`)?.scrollIntoView({ behavior: motion.reduce ? "auto" : "smooth", block: "start" });
    setActive(key);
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

          <Section id="sec-general" icon="settings" title="常规" hint="新建实例与默认资源分配">
            <Row label="默认最大内存" description="新建实例时的默认内存分配，可在实例设置中覆盖。">
              <div class="set-slider">
                <Slider
                  value={memory()}
                  onChange={(value) => { setMemory(value); markDirty(); }}
                  min={512}
                  max={8192}
                  step={256}
                  format={(value) => `${value} MB · ${(value / 1024).toFixed(value % 1024 === 0 ? 0 : 1)} GB`}
                  marks={[1024, 4096, 8192]}
                />
              </div>
            </Row>
          </Section>

          <AppearanceSection />
          <WorkspaceSection />

          <JavaSection />

          <AboutSection />

          <Section id="sec-downloads" icon="download" title="下载" hint="并发连接与资源镜像">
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

          <Section id="sec-advanced" icon="code" title="高级" hint="附加到所有实例的启动参数">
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

          <Section id="sec-logs" icon="article" title="客户端日志" hint="后端运行日志的实时视图">
            <SystemLogPanel />
          </Section>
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

  const run = (force: boolean): void => {
    setChecking(true);
    appApi
      .updateCheck(force)
      .then((r) => { setResult(r); if (r.latestVersion === null) toast.error("检查更新失败：未配置更新源或网络不可用"); })
      .catch(() => toast.error("检查更新失败"))
      .finally(() => setChecking(false));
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
                ? `发布于 ${result()!.publishedAt?.slice(0, 10) ?? "未知日期"}。点击前往发布页下载。`
                : "当前已是上游最新发布版本."
            }
          >
            <Show when={result()!.updateAvailable && result()!.releaseUrl}>
              <Button size="sm" variant="primary" onClick={() => void window.launcher?.openExternal(result()!.releaseUrl!)}>
                前往发布页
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

function JavaSection() {
  const java = useJavaRuntimes();
  const scan = useJavaScan();
  const addJava = useJavaAdd();
  const removeJava = useJavaRemove();
  const runtimes = () => java.data ?? [];
  const [manualPath, setManualPath] = createSignal("");
  const [addStatus, setAddStatus] = createSignal<"idle" | "validating" | "success" | "error">("idle");
  const [addError, setAddError] = createSignal("");

  const handleAdd = async (): Promise<void> => {
    const path = manualPath().trim();
    if (!path) return;
    setAddStatus("validating");
    setAddError("");
    try {
      await addJava.mutateAsync(path);
      setAddStatus("success");
      setManualPath("");
      toast.success("Java 路径已添加");
      setTimeout(() => setAddStatus("idle"), 2000);
    } catch (err) {
      setAddStatus("error");
      setAddError(err instanceof Error ? err.message : "验证失败，路径无效");
    }
  };

  const handleRemove = async (path: string): Promise<void> => {
    try {
      await removeJava.mutateAsync(path);
      toast.success("已移除");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移除失败");
    }
  };

  const handleScan = (deep: boolean): void => {
    scan.mutate(deep, {
      onSuccess: (result) => {
        const stats = result.stats;
        if (!stats) {
          toast.success(`扫描完成，发现 ${result.runtimes.length} 个 Java 运行时`);
          return;
        }
        const parts = [
          `耗时 ${(stats.durationMs / 1000).toFixed(1)} 秒`,
          `候选 ${stats.candidates}`,
          `实测 ${stats.probed}`,
          stats.cached > 0 ? `缓存命中 ${stats.cached}` : null,
          stats.dirsScanned !== undefined ? `浏览目录 ${stats.dirsScanned}` : null,
          stats.deepScanTimedOut ? "已触及时间上限，结果可能不完整" : null,
        ].filter((part): part is string => part !== null);
        toast.success(`${deep ? "深度扫描" : "扫描"}完成，发现 ${result.runtimes.length} 个 Java 运行时（${parts.join(" · ")}）`);
      },
      onError: () => toast.error(deep ? "深度扫描失败" : "扫描失败"),
    });
  };

  const scanSummary = createMemo(() => {
    const stats = scan.data?.stats;
    if (!stats) return "";
    return [
      `上次扫描：${stats.deep ? "深度" : "快速"}`,
      `耗时 ${(stats.durationMs / 1000).toFixed(1)}s`,
      `候选 ${stats.candidates}`,
      `实测 ${stats.probed}`,
      `缓存 ${stats.cached}`,
      stats.dirsScanned !== undefined ? `目录 ${stats.dirsScanned}` : null,
      stats.deepScanTimedOut ? "触及时间上限" : null,
    ].filter(Boolean).join(" · ");
  });

  return (
    <Section id="sec-java" icon="coffee" title="Java 运行时" hint="启动时按 Minecraft 版本要求自动匹配">
      <div class="java-toolbar">
        <p>已列出 {runtimes().length} 个运行时（含不可用的手动路径）</p>
        <div class="java-toolbar__actions">
          <Tip label="深度扫描全部磁盘：遍历所有挂载盘查找 Java（较慢，受时间预算限制）">
            <Button size="sm" variant="ghost" icon={<AppIcon name="hard_drive" size={15} />} loading={scan.isPending && scan.variables === true} disabled={scan.isPending} onClick={() => handleScan(true)}>
              深度扫描
            </Button>
          </Tip>
          <Tip label="重新扫描系统中的 Java">
            <Button size="sm" variant="soft" icon={<AppIcon name="refresh" size={15} />} loading={scan.isPending && scan.variables !== true} disabled={scan.isPending} onClick={() => handleScan(false)}>
              扫描
            </Button>
          </Tip>
        </div>
      </div>

      <Show when={scanSummary()}>
        <p class="java-scan-summary">{scanSummary()}</p>
      </Show>

      <div class="java-add">
        <TextInput
          class="java-add__input"
          fullWidth
          value={manualPath()}
          onInput={(event) => {
            setManualPath(event.currentTarget.value);
            if (addStatus() !== "idle") setAddStatus("idle");
          }}
          onKeyDown={(event) => { if (event.key === "Enter") void handleAdd(); }}
          placeholder="输入 Java 可执行文件路径，如 C:\Program Files\Eclipse Adoptium\jdk-21\bin\java.exe"
          aria-label="Java 可执行文件路径"
          error={addStatus() === "error" ? addError() : undefined}
          hint={addStatus() === "success" ? "验证通过，已添加" : undefined}
          disabled={addJava.isPending}
        />
        <Button
          variant="primary"
          loading={addStatus() === "validating"}
          disabled={!manualPath().trim() || addJava.isPending}
          onClick={() => void handleAdd()}
        >
          添加
        </Button>
      </div>

      <Show when={java.isLoading}>
        <div class="java-list" aria-busy="true">
          <For each={[0, 1]}>
            {() => <div class="java-row"><Skeleton width={58} height={19} radius={999} /><Skeleton width="45%" height={13} /></div>}
          </For>
        </div>
      </Show>

      <Show when={!java.isLoading && runtimes().length === 0}>
        <EmptyState
          compact
          icon={<AppIcon name="coffee" size={24} />}
          title="未检测到 Java"
          description="安装 Java（如 Adoptium Temurin）后重新扫描，或在上方手动添加路径。"
        />
      </Show>

      <Show when={runtimes().length > 0}>
        <ul class="java-list">
          <For each={runtimes()}>
            {(runtime) => (
              <li class="java-row" data-unavailable={runtime.available === false || undefined}>
                <Badge size="sm" tone={runtime.available === false ? "danger" : "accent"}>
                  Java {runtime.majorVersion}
                  {runtime.available === false ? " · 不可用" : ""}
                </Badge>
                <span class="java-row__arch">{runtime.architecture}</span>
                <Badge size="sm" tone="outline">
                  {runtime.source === "system" ? "系统" : runtime.source === "managed" ? "托管" : "手动"}
                </Badge>
                <Tip label={runtime.path}>
                  <span class="java-row__path">{runtime.path}</span>
                </Tip>
                <span class="java-row__vendor">{runtime.vendor ?? runtime.versionString ?? ""}</span>
                <Show when={runtime.source === "explicit"}>
                  <Tip label="移除此路径">
                    <IconButton label={`移除 ${runtime.path}`} size="sm" tone="danger" disabled={removeJava.isPending} onClick={() => void handleRemove(runtime.path)}>
                      <AppIcon name="delete" size={15} />
                    </IconButton>
                  </Tip>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Section>
  );
}
