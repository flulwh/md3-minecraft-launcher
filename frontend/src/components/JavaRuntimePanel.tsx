import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { javaApi } from "../api/systemApi";
import type { JavaRuntime } from "../api/types";
import {
  useJavaAdd,
  useJavaDownload,
  useJavaManaged,
  useJavaRemove,
  useJavaRemoveManaged,
  useJavaRuntimes,
  useJavaScan,
  useSaveSettings,
  useSettings,
} from "../hooks/queries";
import { toast } from "../stores/toastStore";
import {
  Badge,
  Button,
  Confirm,
  EmptyState,
  ErrorState,
  IconButton,
  Select,
  Skeleton,
  TextInput,
  Tip,
} from "../fabrickit";

function sourceLabel(source: JavaRuntime["source"]): string {
  if (source === "managed") return "托管";
  if (source === "explicit") return "手动";
  return "系统";
}

function runtimeTitle(runtime: JavaRuntime): string {
  return runtime.versionString ?? `Java ${runtime.majorVersion}`;
}

export function JavaRuntimePanel() {
  const java = useJavaRuntimes();
  const scan = useJavaScan();
  const addJava = useJavaAdd();
  const removeJava = useJavaRemove();
  const removeManaged = useJavaRemoveManaged();
  const managed = useJavaManaged();
  const downloadJava = useJavaDownload();
  const settings = useSettings();
  const save = useSaveSettings();
  // Reading `data` while pending would suspend the page and stall the tab switch.
  const runtimes = () => (java.isPending ? [] : java.data ?? []);
  const preferredPath = () => (settings.isPending ? "" : settings.data?.preferredJavaPath ?? "");
  const [manualPath, setManualPath] = createSignal("");
  const [addStatus, setAddStatus] = createSignal<"idle" | "validating" | "success" | "error">("idle");
  const [addError, setAddError] = createSignal("");
  const [testingPath, setTestingPath] = createSignal<string | null>(null);
  const [pendingRemove, setPendingRemove] = createSignal<JavaRuntime | null>(null);

  const javaSummary = createMemo(() => {
    const list = runtimes();
    const total = list.length;
    const unavailable = list.filter((runtime) => runtime.available === false).length;
    if (java.isLoading) return "正在读取 Java 运行时…";
    if (total === 0 && java.isError) return "Java 列表读取失败";
    if (total === 0) return "还没有 Java。扫描本机，或下载 Temurin。";
    if (unavailable > 0) return `${total} 个 Java · ${unavailable} 个不可用`;
    return `${total} 个 Java 可用`;
  });

  const defaultOptions = createMemo(() => [
    { value: "", label: "自动匹配" },
    ...runtimes()
      .filter((runtime) => runtime.available !== false)
      .map((runtime) => ({
        value: runtime.path,
        label: `${runtimeTitle(runtime)} · ${sourceLabel(runtime.source)}`,
      })),
  ]);

  const catalog = createMemo(() => {
    const installed = runtimes();
    return (managed.isPending ? [] : managed.data ?? []).map((item) => {
      const managedRuntime = installed.find((runtime) => runtime.source === "managed" && runtime.majorVersion === item.major);
      const anyRuntime = installed.find((runtime) => runtime.majorVersion === item.major && runtime.available !== false);
      return {
        ...item,
        managedRuntime,
        anyRuntime,
        status: managedRuntime ? "已安装托管" : anyRuntime ? "本机已有" : "未安装",
      };
    });
  });

  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(resetTimer));
  const handleAdd = async (path = manualPath().trim()): Promise<void> => {
    if (!path) return;
    setAddStatus("validating");
    setAddError("");
    try {
      await addJava.mutateAsync(path);
      setAddStatus("success");
      setManualPath("");
      toast.success("Java 路径已添加");
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => setAddStatus("idle"), 2000);
    } catch (err) {
      setAddStatus("error");
      setAddError(err instanceof Error ? err.message : "验证失败，路径无效");
    }
  };

  const handleBrowse = async (): Promise<void> => {
    const picked = await window.launcher?.pickJava?.();
    if (!picked) return;
    setManualPath(picked);
    await handleAdd(picked);
  };

  const handleTest = async (path: string): Promise<void> => {
    if (testingPath()) return;
    setTestingPath(path);
    try {
      const result = await javaApi.test(path);
      const version = result.runtime.versionString ?? `Java ${result.runtime.majorVersion}`;
      toast.success(`${version} · ${result.runtime.architecture} · 可用`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Java 测试失败");
    } finally {
      setTestingPath(null);
    }
  };

  const setDefault = (path: string): void => {
    save.mutate(
      { preferredJavaPath: path || null },
      {
        onSuccess: () => toast.success(path ? "已设为默认 Java" : "已改回自动匹配"),
        onError: (err) => toast.error(err instanceof Error ? err.message : "默认 Java 保存失败"),
      },
    );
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

  const confirmRemove = async (): Promise<void> => {
    const runtime = pendingRemove();
    if (!runtime) return;
    try {
      if (runtime.source === "managed") await removeManaged.mutateAsync(runtime.majorVersion);
      else await removeJava.mutateAsync(runtime.path);
      if (preferredPath() === runtime.path) {
        await save.mutateAsync({ preferredJavaPath: null });
      }
      setPendingRemove(null);
      toast.success(runtime.source === "managed" ? `已删除托管 Java ${runtime.majorVersion}` : "已移除手动路径");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "删除失败");
    }
  };

  return (
    <div class="java-manage">
      <div class="java-toolbar">
        <div class="java-toolbar__copy">
          <p>{javaSummary()}</p>
          <Show when={scanSummary()}>
            <small>{scanSummary()}</small>
          </Show>
        </div>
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

      <section class="java-block java-block--inline" aria-label="默认 Java">
        <header class="java-block__head">
          <div>
            <h3>默认运行时</h3>
            <p>实例未单独指定 Java 时使用。自动匹配会按 Minecraft 版本选择兼容运行时。</p>
          </div>
        </header>
        <Select
          class="java-default"
          value={preferredPath()}
          onChange={setDefault}
          ariaLabel="默认 Java 运行时"
          options={defaultOptions()}
          disabled={save.isPending}
        />
      </section>

      <section class="java-block" aria-label="已安装 Java">
        <header class="java-block__head">
          <div>
            <h3>已安装</h3>
            <p>每一项都显示版本、来源和可用性。测试会运行 java -version。</p>
          </div>
        </header>

        <Show when={java.isLoading}>
          <div class="java-list" aria-busy="true">
            <For each={[0, 1]}>
              {() => (
                <div class="java-card">
                  <div class="java-card__main java-card__main--loading">
                    <Skeleton width={120} height={14} />
                    <Skeleton width="36%" height={10} />
                    <Skeleton width="56%" height={10} />
                  </div>
                  <Skeleton width={96} height={24} radius="var(--c-r-sm)" />
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={java.isError && runtimes().length === 0}>
          <ErrorState title="无法读取 Java 运行时" error={java.error} onRetry={() => void java.refetch()} />
        </Show>

        <Show when={!java.isLoading && !java.isError && runtimes().length === 0}>
          <EmptyState
            compact
            icon={<AppIcon name="coffee" size={24} />}
            title="未检测到 Java"
            description="下载下方 Temurin，或手动添加 java.exe 路径。"
          />
        </Show>

        <Show when={runtimes().length > 0}>
          <ul class="java-list">
            <For each={runtimes()}>
              {(runtime) => {
                const unavailable = () => runtime.available === false;
                const isDefault = () => preferredPath() === runtime.path;
                const canDelete = () => runtime.source === "explicit" || runtime.source === "managed";
                return (
                  <li class="java-card" data-unavailable={unavailable() || undefined} data-default={isDefault() || undefined}>
                    <div class="java-card__main">
                      <div class="java-card__title">
                        <strong>Java {runtime.majorVersion}</strong>
                        <Badge size="sm" tone={unavailable() ? "danger" : "success"}>{unavailable() ? "不可用" : "可用"}</Badge>
                        <Badge size="sm" tone="outline">{sourceLabel(runtime.source)}</Badge>
                        <Show when={isDefault()}><Badge size="sm" tone="accent">默认</Badge></Show>
                      </div>
                      <p class="java-card__meta">
                        {[runtime.vendor ?? "未知发行版", runtime.architecture, runtime.versionString].filter(Boolean).join(" · ")}
                      </p>
                      <p class="java-card__path" title={runtime.path}>{runtime.path}</p>
                    </div>
                    <div class="java-card__actions">
                      <Button size="sm" variant="ghost" disabled={testingPath() !== null || unavailable()} loading={testingPath() === runtime.path} onClick={() => void handleTest(runtime.path)}>
                        测试
                      </Button>
                      <Button size="sm" variant={isDefault() ? "soft" : "ghost"} disabled={unavailable() || isDefault() || save.isPending} onClick={() => setDefault(runtime.path)}>
                        {isDefault() ? "当前默认" : "设为默认"}
                      </Button>
                      <Show
                        when={canDelete()}
                        fallback={
                          <Tip label="系统 Java 由系统安装，启动器只记录路径">
                            <IconButton label={`系统 Java ${runtime.majorVersion} 不可删除`} size="sm" disabled>
                              <AppIcon name="delete" size={15} />
                            </IconButton>
                          </Tip>
                        }
                      >
                        <Tip label={runtime.source === "managed" ? "删除托管运行时" : "移除此路径"}>
                          <IconButton label={`删除 ${runtime.path}`} size="sm" tone="danger" disabled={removeJava.isPending || removeManaged.isPending} onClick={() => setPendingRemove(runtime)}>
                            <AppIcon name="delete" size={15} />
                          </IconButton>
                        </Tip>
                      </Show>
                    </div>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
      </section>

      <section class="java-block" aria-label="下载 Temurin">
        <header class="java-block__head">
          <div>
            <h3>下载 Temurin</h3>
            <p>从 Eclipse Adoptium 下载托管 JRE。已安装的版本可以删除后重新下载。</p>
          </div>
        </header>
        <Show when={managed.isError && catalog().length === 0}>
          <ErrorState title="无法读取可下载的版本" error={managed.error} onRetry={() => void managed.refetch()} />
        </Show>
        <div class="java-catalog" aria-busy={managed.isLoading || undefined}>
          <Show when={managed.isLoading}>
            <For each={[0, 1, 2, 3, 4]}>{() => <Skeleton width="100%" height={104} radius="var(--c-r-sm)" />}</For>
          </Show>
          <For each={catalog()}>
            {(item) => (
              <article class="java-catalog__card" data-installed={item.managedRuntime ? true : undefined}>
                <div>
                  <strong>Java {item.major}</strong>
                  <p>{item.label}</p>
                  <Badge size="sm" tone={item.managedRuntime ? "success" : "outline"}>{item.status}</Badge>
                </div>
                <Show
                  when={!item.managedRuntime}
                  fallback={
                    <Button size="sm" variant="ghost" disabled={removeManaged.isPending} onClick={() => item.managedRuntime && setPendingRemove(item.managedRuntime)}>
                      删除
                    </Button>
                  }
                >
                  <Button
                    size="sm"
                    variant="soft"
                    loading={downloadJava.isPending && downloadJava.variables === item.major}
                    disabled={downloadJava.isPending}
                    onClick={() => {
                      downloadJava.mutate(item.major, {
                        onSuccess: (result) => toast.success(`已安装并检测 ${result.runtime.versionString ?? `Java ${result.runtime.majorVersion}`}`),
                        onError: (err) => toast.error(err instanceof Error ? err.message : "Java 下载失败"),
                      });
                    }}
                  >
                    下载
                  </Button>
                </Show>
              </article>
            )}
          </For>
        </div>
      </section>

      <section class="java-block" aria-label="手动添加 Java">
        <header class="java-block__head">
          <div>
            <h3>手动添加</h3>
            <p>选择 java.exe 或 javaw.exe，启动器会先验证再写入列表。</p>
          </div>
        </header>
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
            placeholder="例如 C:\Program Files\Eclipse Adoptium\jdk-21\bin\java.exe"
            aria-label="Java 可执行文件路径"
            error={addStatus() === "error" ? addError() : undefined}
            hint={addStatus() === "success" ? "验证通过，已添加" : undefined}
            disabled={addJava.isPending}
          />
          <Show when={typeof window !== "undefined" && Boolean(window.launcher?.pickJava)}>
            <Button variant="ghost" disabled={addJava.isPending} onClick={() => void handleBrowse()}>浏览</Button>
          </Show>
          <Button
            variant="primary"
            loading={addStatus() === "validating"}
            disabled={!manualPath().trim() || addJava.isPending}
            onClick={() => void handleAdd()}
          >
            添加
          </Button>
        </div>
      </section>

      <Confirm
        open={pendingRemove() !== null}
        onClose={() => setPendingRemove(null)}
        title={pendingRemove()?.source === "managed" ? `删除托管 Java ${pendingRemove()?.majorVersion}？` : "移除这个 Java 路径？"}
        danger
        confirmText="删除"
        loading={removeJava.isPending || removeManaged.isPending}
        message={
          pendingRemove()?.source === "managed"
            ? "将删除启动器下载的 Temurin 文件。系统里其他 Java 不受影响。"
            : "只会从列表中移除这条手动路径，不会删除磁盘上的 Java 文件。"
        }
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
}
