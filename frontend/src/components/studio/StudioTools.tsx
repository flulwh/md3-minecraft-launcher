import { For, Index, Show, createMemo, createSignal } from "solid-js";
import type { ContentEntry, InstanceDto } from "../../api/types";
import { AppIcon } from "../../design-system/AppIcon";
import { useContent, useHealth, useInstances, useSettings, useToggleContent } from "../../hooks/queries";
import { toast } from "../../stores/toastStore";
import { workspaceStore } from "../../stores/workspaceStore";
import { buildInstanceReport, buildModpackManifest, copyText, downloadText, fmtDuration } from "../../lib/toolkit";
import {
  analyzeCrashLog,
  offlineUuid,
  parseMinecraftColors,
  parseServerAddress,
  redactLog,
  recommendMemory,
  scanModConflicts,
} from "../../lib/toolkit";
import { Presence, retained } from "./presence";
import { buildJvmArgs } from "../../lib/toolkit";
import {
  Badge,
  Button,
  IconButton,
  Select,
  Skeleton,
  Slider,
  Switch,
  TextArea,
  TextInput,
  Tip,
  type BadgeTone,
} from "../../fabrickit";

const SAMPLE_CRASH = `[12:04:31] [main/ERROR]: java.lang.OutOfMemoryError: Java heap space
[12:04:31] [main/ERROR]: Mixin apply failed: mixin.mod.json:mod.mixin -> net.minecraft.client.Minecraft
Caused by: java.lang.NoClassDefFoundError: net/fabricmc/api/ClientModInitializer`;

const SAMPLE_LOG = `[12:04:31] [Render thread/INFO]: Setting user: Steve
[12:04:31] [Render thread/INFO]: accessToken=eyJhbGciOiJIUzI1NiJ9.payload.signature
[12:04:31] [Render thread/INFO]: UUID: 069a79f4-44e9-4726-a5be-fca90e38aaf5
[12:04:31] [Render thread/INFO]: connecting to mc.example.net/203.0.113.7:25565`;

function ToolCard(props: { icon: string; title: string; hint: string; children: import("solid-js").JSX.Element }) {
  return (
    <section class="fk-card studio-tool" aria-label={props.title}>
      <header class="studio-tool__head">
        <span class="studio-tool__icon"><AppIcon name={props.icon} size={18} /></span>
        <div class="studio-tool__copy">
          <h3>{props.title}</h3>
          <p>{props.hint}</p>
        </div>
      </header>
      <div class="studio-tool__body">{props.children}</div>
    </section>
  );
}

function ToolSkeleton(props: { height?: number }) {
  return (
    <div class="studio-tool-skeleton" aria-busy="true" aria-label="正在载入">
      <Show when={props.height} fallback={<><Skeleton width="72%" height={12} radius="var(--c-r-xs)" /><Skeleton width="48%" height={12} radius="var(--c-r-xs)" /></>}>
        <Skeleton width="100%" height={props.height} radius="var(--c-r-sm)" />
      </Show>
    </div>
  );
}

const NoInstance = () => <p class="studio-muted">还没有可用的实例，新建或导入一个后再试。</p>;

async function copy(label: string, text: string): Promise<void> {
  const ok = await copyText(text);
  if (ok) toast.success(`${label}已复制`);
  else toast.error("复制失败，请手动选择文本");
}

function swatch(code: string): string | undefined {
  return /^&[0-9a-f]$/.test(code) ? parseMinecraftColors(`${code}x`)[0]?.color ?? undefined : undefined;
}

function titleOf(instances: InstanceDto[], id: string): string {
  return instances.find((instance) => instance.id === id)?.name ?? "实例";
}

export function CrashAnalyzer(): import("solid-js").JSX.Element {
  const [text, setText] = createSignal("");
  const findings = createMemo(() => analyzeCrashLog(text()));
  const shownFindings = retained(() => (findings().length > 0 ? findings() : null));
  const report = createMemo(() => {
    if (findings().length === 0) return "";
    return [
      "# 崩溃分析",
      "",
      ...findings().flatMap((finding) => [
        `## ${finding.title}（${finding.severity}）`,
        "",
        finding.detail,
        "",
        `**建议**：${finding.fix}`,
        "",
      ]),
    ].join("\n");
  });
  return (
    <ToolCard icon="fact_check" title="崩溃日志分析" hint="粘贴 crash-report 或 latest.log，匹配内置错误签名">
      <TextArea
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        placeholder="粘贴崩溃日志或 latest.log 的关键段落…"
        rows={6}
        aria-label="崩溃日志"
      />
      <div class="studio-tool__actions">
        <Button size="sm" variant="soft" onClick={() => setText(SAMPLE_CRASH)}>填入示例</Button>
        <Presence when={text().trim()}>
          <Button size="sm" variant="ghost" icon={<AppIcon name="delete_sweep" size={14} />} onClick={() => setText("")}>清空</Button>
        </Presence>
        <span class="studio-tool__spacer" />
        <Button
          size="sm"
          variant="primary"
          icon={<AppIcon name="content_copy" size={14} />}
          disabled={!report()}
          onClick={() => void copy("分析报告", report())}
        >
          复制报告
        </Button>
      </div>
      <Presence when={findings().length > 0 && text().trim()}>
        <ul class="studio-findings">
          <For each={shownFindings() ?? []}>
            {(finding) => (
              <li class="studio-finding" data-severity={finding.severity}>
                <div class="studio-finding__top">
                  <Badge size="sm" tone={finding.severity === "fatal" ? "danger" : finding.severity === "warning" ? "warning" : "neutral"}>
                    {finding.severity === "fatal" ? "致命" : finding.severity === "warning" ? "警告" : "提示"}
                  </Badge>
                  <strong>{finding.title}</strong>
                </div>
                <p>{finding.detail}</p>
                <p class="studio-finding__fix"><AppIcon name="auto_fix" size={13} /><span>{finding.fix}</span></p>
              </li>
            )}
          </For>
        </ul>
      </Presence>
    </ToolCard>
  );
}

export function LogRedactor(): import("solid-js").JSX.Element {
  const [text, setText] = createSignal("");
  const result = createMemo(() => redactLog(text()));
  const shown = retained(() => (text().trim() ? result() : null));
  const countLabel = createMemo(() =>
    Object.entries(shown()?.counts ?? {}).map(([label, count]) => `${label} ${count}`).join(" · ") || "未发现敏感字段",
  );
  return (
    <ToolCard icon="lock" title="日志脱敏" hint="移除令牌、邮箱、UUID、IP 与家目录后再分享">
      <TextArea
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        placeholder="粘贴要分享的日志…"
        rows={6}
        aria-label="待脱敏日志"
      />
      <div class="studio-tool__actions">
        <Button size="sm" variant="soft" onClick={() => setText(SAMPLE_LOG)}>填入示例</Button>
        <span class="studio-tool__spacer" />
        <Button size="sm" variant="ghost" disabled={!text()} onClick={() => void copy("脱敏日志", result().text)}>复制</Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!text()}
          onClick={() => downloadText("flu-log-redacted.txt", result().text)}
        >
          下载
        </Button>
      </div>
      <Presence when={text().trim()}>
        <div class="studio-result-line">
          <AppIcon name="shield" size={13} />
          <span>{countLabel()}</span>
        </div>
        <pre class="studio-code studio-code--log">{shown()?.text}</pre>
      </Presence>
    </ToolCard>
  );
}

export function ServerAddressTool(): import("solid-js").JSX.Element {
  const [value, setValue] = createSignal("play.example.net");
  const parsed = createMemo(() => parseServerAddress(value()));
  const valid = retained(() => { const next = parsed(); return "error" in next ? null : next; });
  const data = () => valid()!;
  return (
    <ToolCard icon="public" title="服务器地址解析" hint="拆分主机与端口，识别 IP、本地与 SRV 场景">
      <TextInput
        value={value()}
        onInput={(event) => setValue(event.currentTarget.value)}
        placeholder="play.example.net / [::1]:25565"
        label="服务器地址"
      />
      <Show when={"error" in parsed()}>
        <p class="studio-error">{(parsed() as { error: string }).error}</p>
      </Show>
      <Presence when={!("error" in parsed())}>
              <dl class="studio-kv">
                <div><dt>主机</dt><dd>{data().host}</dd></div>
                <div><dt>端口</dt><dd>{data().port}</dd></div>
                <div><dt>类型</dt><dd>{data().isLocal ? "本地 / 局域网" : data().isIp ? "直接 IP" : "域名"}</dd></div>
              </dl>
              <div class="studio-tool__actions">
                <Badge size="sm" tone={data().likelySrv ? "accent" : "outline"}>{data().likelySrv ? "可能使用 SRV 记录" : "直接连接"}</Badge>
                <span class="studio-tool__spacer" />
                <Button size="sm" variant="ghost" onClick={() => void copy("服务器地址", data().display)}>复制地址</Button>
              </div>
              <p class="studio-hint">在多人游戏中粘贴 <code>{data().display}</code>；若域名配置了 SRV，端口可留空。</p>
            </Presence>
    </ToolCard>
  );
}

export function ColorCodeTool(): import("solid-js").JSX.Element {
  const [value, setValue] = createSignal("&aHello &l&nMinecraft&r &7— &e&lFLU");
  const segments = createMemo(() => parseMinecraftColors(value()));
  const CODES = ["&0", "&1", "&2", "&3", "&4", "&5", "&6", "&7", "&8", "&9", "&a", "&b", "&c", "&d", "&e", "&f", "&l", "&o", "&n", "&m"];
  return (
    <ToolCard icon="palette" title="MOTD / 颜色代码预览" hint="用 & 或 § 编写服务器列表描述与告示">
      <TextInput
        value={value()}
        onInput={(event) => setValue(event.currentTarget.value)}
        label="带格式的文本"
        placeholder="&a欢迎来到 &lFLU &r服务器"
      />
      <div class="studio-color-preview" aria-label="格式预览" data-no-reveal="">
        <Index each={segments()}>
          {(segment) => (
            <span
              style={{
                color: segment().color ?? undefined,
                "font-weight": segment().bold ? 700 : undefined,
                "font-style": segment().italic ? "italic" : undefined,
                "text-decoration": [segment().underline ? "underline" : "", segment().strike ? "line-through" : ""].filter(Boolean).join(" ") || undefined,
                opacity: segment().obfuscated ? 0.55 : undefined,
              }}
            >
              {segment().obfuscated ? "█".repeat(Math.min(segment().text.length, 24)) : segment().text}
            </span>
          )}
        </Index>
      </div>
      <div class="studio-code-chips" role="group" aria-label="插入格式代码">
        <For each={CODES}>
          {(code) => (
            <button type="button" class="studio-code-chip" onClick={() => setValue(`${value()}${code}`)}>
              <Show when={swatch(code)}>{(color) => <i style={{ background: color() }} aria-hidden="true" />}</Show>
              {code}
            </button>
          )}
        </For>
      </div>
      <div class="studio-tool__actions">
        <Button size="sm" variant="ghost" onClick={() => void copy("格式文本", value())}>复制文本</Button>
      </div>
    </ToolCard>
  );
}

export function OfflineUuidTool(): import("solid-js").JSX.Element {
  const [name, setName] = createSignal("Steve");
  const uuid = createMemo(() => (name().trim() ? offlineUuid(name()) : ""));
  return (
    <ToolCard icon="account_circle" title="离线玩家 UUID" hint="生成 Java 版离线模式使用的 v3 UUID">
      <TextInput value={name()} onInput={(event) => setName(event.currentTarget.value)} label="玩家名" placeholder="Steve" maxlength={16} />
      <Show when={uuid()} fallback={<p class="studio-hint">输入玩家名后生成。</p>}>
        <div class="studio-copy-field">
          <code>{uuid()}</code>
          <IconButton label="复制 UUID" size="sm" onClick={() => void copy("UUID", uuid())}>
            <AppIcon name="content_copy" size={14} />
          </IconButton>
        </div>
        <p class="studio-hint">算法与 Java 的 <code>UUID.nameUUIDFromBytes("OfflinePlayer:" + name)</code> 一致；大小写不同会得到不同 UUID。</p>
      </Show>
    </ToolCard>
  );
}

export function ModConflictTool(props: { instances: InstanceDto[] }): import("solid-js").JSX.Element {
  const [instanceId, setInstanceId] = createSignal(props.instances[0]?.id ?? "");
  const mods = useContent(() => instanceId() || undefined, "mod");
  const toggle = useToggleContent(() => instanceId(), "mod");
  const conflicts = createMemo(() => scanModConflicts(mods.data ?? []));
  const enabledCount = createMemo(() => (mods.data ?? []).filter((entry) => entry.enabled).length);

  const toggleEntry = (entry: ContentEntry): void => {
    toggle.mutate(
      { fileName: entry.fileName, enabled: !entry.enabled },
      {
        onSuccess: () => toast.success(`${entry.enabled ? "已禁用" : "已启用"} ${entry.fileName}`),
        onError: (error) => toast.error(error instanceof Error ? error.message : "操作失败"),
      },
    );
  };

  return (
    <ToolCard icon="extension" title="Mod 冲突扫描" hint="按 Mod 标识归组，找出多版本、重复文件与已知互斥">
      <Select
        value={instanceId()}
        onChange={setInstanceId}
        ariaLabel="选择要扫描的实例"
        options={props.instances.map((instance) => ({ value: instance.id, label: instance.name }))}
        placeholder="选择实例"
      />
      <div class="studio-inline-stats">
        <Badge size="sm" tone="outline">{mods.data?.length ?? 0} 个文件</Badge>
        <Badge size="sm" tone="success">{enabledCount()} 个启用</Badge>
        <Badge size="sm" tone={conflicts().length ? "danger" : "neutral"}>{conflicts().length} 个问题</Badge>
        <Button size="sm" variant="ghost" onClick={() => void mods.refetch()} loading={mods.isFetching}>重新扫描</Button>
      </div>
      <Show when={!instanceId()}><NoInstance /></Show>
      <Show when={instanceId() && mods.isLoading}><ToolSkeleton /></Show>
      <Show when={!mods.isLoading && instanceId() && conflicts().length === 0}>
        <div class="studio-ok" role="status"><AppIcon name="check_circle" size={16} /><span><strong>没有发现冲突</strong><small>未检测到多版本共存或已知互斥组合。</small></span></div>
      </Show>
      <Presence when={conflicts().length > 0}>
        <ul class="studio-conflicts">
          <For each={conflicts()}>
            {(conflict) => (
              <li class="studio-conflict" data-kind={conflict.kind}>
                <div class="studio-conflict__head">
                  <Badge size="sm" tone={conflict.kind === "known" ? "danger" : "warning"}>
                    {conflict.kind === "known" ? "互斥" : conflict.kind === "duplicate" ? "重复" : "多版本"}
                  </Badge>
                  <strong>{conflict.key === conflict.fileName ? conflict.fileName : conflict.key}</strong>
                </div>
                <p>{conflict.detail}</p>
                <ul class="studio-conflict__files">
                  <For each={conflict.entries}>
                    {(entry) => (
                      <li>
                        <span data-enabled={entry.enabled || undefined}>{entry.fileName}</span>
                        <Button size="sm" variant="link" onClick={() => toggleEntry(entry)}>{entry.enabled ? "禁用" : "启用"}</Button>
                      </li>
                    )}
                  </For>
                </ul>
              </li>
            )}
          </For>
        </ul>
      </Presence>
    </ToolCard>
  );
}

function useInstanceSelection(props: { instances: InstanceDto[] }) {
  const [instanceId, setInstanceId] = createSignal(props.instances[0]?.id ?? "");
  const instance = createMemo(() => props.instances.find((item) => item.id === instanceId()));
  return { instanceId, setInstanceId, instance };
}

export function ManifestTool(props: { instances: InstanceDto[] }): import("solid-js").JSX.Element {
  const { instanceId, setInstanceId, instance } = useInstanceSelection(props);
  const mods = useContent(() => instanceId() || undefined, "mod");
  const [includeDisabled, setIncludeDisabled] = createSignal(true);
  const manifest = createMemo(() => {
    const inst = instance();
    if (!inst) return "";
    const list = includeDisabled() ? (mods.data ?? []) : (mods.data ?? []).filter((entry) => entry.enabled);
    const notes = workspaceStore.getState().notes[inst.id] ?? "";
    return buildModpackManifest(inst, list, notes);
  });
  return (
    <ToolCard icon="backup" title="整合包清单生成器" hint="导出可复现的 Mod 文件清单与加载器元数据">
      <Select
        value={instanceId()}
        onChange={setInstanceId}
        ariaLabel="选择整合包实例"
        options={props.instances.map((item) => ({ value: item.id, label: item.name }))}
        placeholder="选择实例"
      />
      <Switch checked={includeDisabled()} onChange={setIncludeDisabled} label="包含已禁用的 Mod" />
      <Show when={manifest()} fallback={<NoInstance />}>
        <Show when={!mods.isLoading} fallback={<ToolSkeleton height={160} />}>
          <pre class="studio-code">{manifest()}</pre>
        </Show>
        <div class="studio-tool__actions">
          <Button size="sm" variant="ghost" onClick={() => void copy("清单", manifest())}>复制 JSON</Button>
          <Button size="sm" variant="primary" onClick={() => downloadText(`${instance()?.name ?? "instance"}.manifest.json`, manifest(), "application/json")}>下载清单</Button>
        </div>
      </Show>
    </ToolCard>
  );
}

export function ReportTool(props: { instances: InstanceDto[] }): import("solid-js").JSX.Element {
  const { instanceId, setInstanceId, instance } = useInstanceSelection(props);
  const collections = workspaceStore((state) => state.collections);
  const notes = workspaceStore((state) => state.notes);
  const report = createMemo(() => {
    const inst = instance();
    if (!inst) return "";
    const memberships = collections()
      .filter((collection) => collection.instanceIds.includes(inst.id))
      .map((collection) => collection.name);
    return buildInstanceReport(inst, notes()[inst.id] ?? "", memberships);
  });
  return (
    <ToolCard icon="description" title="实例报告" hint="生成包含启动配置、标签与备注的 Markdown 报告">
      <Select
        value={instanceId()}
        onChange={setInstanceId}
        ariaLabel="选择要生成报告的实例"
        options={props.instances.map((item) => ({ value: item.id, label: item.name }))}
        placeholder="选择实例"
      />
      <Show when={report()} fallback={<NoInstance />}>
        <pre class="studio-code studio-code--report">{report()}</pre>
        <div class="studio-tool__actions">
          <Button size="sm" variant="ghost" onClick={() => void copy("实例报告", report())}>复制 Markdown</Button>
          <Button size="sm" variant="primary" onClick={() => downloadText(`${instance()?.name ?? "instance"}-report.md`, report(), "text/markdown")}>下载 .md</Button>
        </div>
      </Show>
    </ToolCard>
  );
}

export function DiagnosticsTool(): import("solid-js").JSX.Element {
  const instances = useInstances();
  const health = useHealth();
  const settings = useSettings();
  const [generated, setGenerated] = createSignal("");
  const generate = (): void => {
    const payload = {
      generatedAt: new Date().toISOString(),
      app: "flu launcher",
      userAgent: navigator.userAgent,
      locale: navigator.language,
      viewport: `${window.innerWidth}×${window.innerHeight}`,
      health: health.data ?? null,
      settings: settings.data ?? null,
      instances: (instances.data ?? []).map((instance) => ({
        name: instance.name,
        minecraftVersion: instance.minecraftVersion,
        loader: instance.loader,
        loaderVersion: instance.loaderVersion,
        status: instance.status,
        memoryMaxMb: instance.memoryMaxMb,
        tags: instance.tags,
        lastError: instance.lastError,
      })),
      workspace: {
        collections: workspaceStore.getState().collections.length,
        presets: workspaceStore.getState().presets.length,
        notes: Object.keys(workspaceStore.getState().notes).length,
      },
    };
    const text = JSON.stringify(payload, null, 2);
    setGenerated(text);
    toast.success("诊断信息已生成");
  };
  return (
    <ToolCard icon="health_and_safety" title="诊断快照" hint="收集版本、健康状态、设置与实例摘要用于反馈">
      <p class="studio-hint">不会包含访问令牌、账户密码或完整日志。生成后请预览再分享。</p>
      <div class="studio-tool__actions">
        <Button size="sm" variant="primary" icon={<AppIcon name="auto_fix" size={14} />} onClick={generate}>生成诊断</Button>
        <Presence when={generated()} class="studio-presence--row">
          <Button size="sm" variant="ghost" onClick={() => void copy("诊断信息", generated())}>复制</Button>
          <Button size="sm" variant="ghost" onClick={() => downloadText("flu-diagnostics.json", generated(), "application/json")}>下载</Button>
        </Presence>
      </div>
      <Show when={generated()}>
        <pre class="studio-code studio-code--short">{generated()}</pre>
      </Show>
    </ToolCard>
  );
}

export function MemoryCalculator(): import("solid-js").JSX.Element {
  const [version, setVersion] = createSignal("1.21.4");
  const [mods, setMods] = createSignal(80);
  const [shaders, setShaders] = createSignal(true);
  const [heavy, setHeavy] = createSignal(false);
  const result = createMemo(() => recommendMemory({ minecraftVersion: version(), modCount: mods(), hasShaders: shaders(), heavy: heavy() }));
  const args = createMemo(() => buildJvmArgs({ minMb: result().minMb, maxMb: result().maxMb, garbageCollector: "g1", extraArgs: ["-XX:+ParallelRefProcEnabled"] }));
  return (
    <ToolCard icon="memory" title="内存估算器" hint="按版本、Mod 数量与光影估算堆大小与 JVM 参数">
      <div class="studio-form-grid">
        <Select
          value={version()}
          onChange={setVersion}
          ariaLabel="Minecraft 版本"
          label="Minecraft"
          options={["1.21.5", "1.21.4", "1.20.4", "1.20.1", "1.19.4", "1.18.2", "1.16.5"].map((value) => ({ value, label: value }))}
        />
        <Slider min={0} max={400} step={10} value={mods()} onChange={setMods} label="Mod 数量" />
      </div>
      <div class="studio-switch-row">
        <Switch checked={shaders()} onChange={setShaders} label="使用光影" />
        <Switch checked={heavy()} onChange={setHeavy} label="大型世界 / 高视距" />
      </div>
      <div class="studio-memory-result">
        <div><span>建议区间</span><strong>{result().minMb}–{result().maxMb} MB</strong></div>
        <Badge size="sm" tone="accent">{result().label}</Badge>
      </div>
      <p class="studio-hint">{result().reason}</p>
      <div class="studio-tool__actions">
        <Button size="sm" variant="ghost" onClick={() => void copy("JVM 参数", args().join(" "))}>复制参数</Button>
      </div>
    </ToolCard>
  );
}

export function StudioTools(props: { instances: InstanceDto[] }): import("solid-js").JSX.Element {
  return (
    <div class="studio-tools">
      <div class="studio-tools__column">
        <CrashAnalyzer />
        <ServerAddressTool />
        <OfflineUuidTool />
        <ManifestTool instances={props.instances} />
        <MemoryCalculator />
      </div>
      <div class="studio-tools__column">
        <LogRedactor />
        <ModConflictTool instances={props.instances} />
        <ColorCodeTool />
        <ReportTool instances={props.instances} />
        <DiagnosticsTool />
      </div>
    </div>
  );
}

// Re-exported for tests that exercise the pure helpers through the UI module.
export { fmtDuration };
