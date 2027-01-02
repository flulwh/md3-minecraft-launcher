import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { LoaderId, ManifestVersion } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import {
  Badge, Button, ChipToggle, Dialog, Select, Skeleton, Slider, Spinner, Switch, TextArea, TextInput,
} from "../fabrickit";
import {
  useCreateInstance,
  useJavaRuntimes,
  useLoaderVersions,
  useLoaders,
  useSettings,
  useSystemMemory,
  useVersions,
} from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { MemoryStatusCard } from "./MemoryStatusCard";
import { FadeShow } from "./InstanceCover";
import { loaderLabel } from "../lib/format";
import { formatMemoryMb, sliderMarks, sliderMaxMb } from "../lib/memory";

/** Memory flags configured via the dedicated slider; reject them in free-text JVM args (#5). */
const MEMORY_JVM_RE = /^-X(?:mx|ms|ss)[0-9.]+[kmgt]?$/i;

export interface CreateInstanceDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (instanceId: string) => void;
}

export function CreateInstanceDialog(props: CreateInstanceDialogProps) {
  const [includeSnapshots, setIncludeSnapshots] = createSignal(false);
  const releases = useVersions({ type: "release", limit: 2000 });
  const snapshots = useVersions({ type: "snapshot", limit: 300 });
  const loaders = useLoaders();
  const settings = useSettings();
  const systemMemory = useSystemMemory();
  const java = useJavaRuntimes();
  const memoryAuto = () => settings.data?.memoryAuto === true;
  const memoryMax = () => sliderMaxMb(systemMemory.data?.totalMemMb, memory());

  const [name, setName] = createSignal("");
  const [version, setVersion] = createSignal<ManifestVersion | null>(null);
  const [loader, setLoader] = createSignal<LoaderId>("vanilla");
  const [loaderVersion, setLoaderVersion] = createSignal<string | null>(null);
  const [memory, setMemory] = createSignal<number>(2048);
  const [javaPath, setJavaPath] = createSignal<string>("");
  const [width, setWidth] = createSignal("854");
  const [height, setHeight] = createSignal("480");
  const [fullscreen, setFullscreen] = createSignal(false);
  const [serverIp, setServerIp] = createSignal("");
  const [jvmArgsText, setJvmArgsText] = createSignal("");
  const [query, setQuery] = createSignal("");
  const [picking, setPicking] = createSignal(true);
  const [advanced, setAdvanced] = createSignal(false);

  const create = useCreateInstance();
  const loaderVersions = useLoaderVersions(
    () => (loader() === "vanilla" ? undefined : loader()),
    () => version()?.id,
  );

  const versionOptions = createMemo(() => {
    const rel = releases.data?.versions ?? [];
    if (!includeSnapshots()) return rel;
    // Snapshots and releases arrive as separate feeds; merge them by release
    // time so the top of the picker is still the newest build either way.
    return [...(snapshots.data?.versions ?? []), ...rel].sort((a, b) =>
      (b.releaseTime ?? "").localeCompare(a.releaseTime ?? ""),
    );
  });

  const filteredVersions = createMemo(() => {
    const all = versionOptions();
    const q = query().trim().toLowerCase();
    if (!q) return all.slice(0, 9);
    return all.filter((item) => item.id.toLowerCase().includes(q)).slice(0, 40);
  });

  createEffect(() => {
    if (!props.open) return;
    setName("");
    setVersion(null);
    setLoader("vanilla");
    setLoaderVersion(null);
    setMemory(
      settings.data?.memoryAuto
        ? (systemMemory.data?.recommendedMb ?? settings.data?.defaultMemoryMaxMb ?? 2048)
        : (settings.data?.defaultMemoryMaxMb ?? 2048),
    );
    setJavaPath("");
    setWidth("854");
    setHeight("480");
    setFullscreen(false);
    setServerIp("");
    setJvmArgsText("");
    setQuery("");
    setPicking(true);
    setAdvanced(false);
  });

  createEffect(() => {
    const v = version();
    if (v && !name()) setName(`Minecraft ${v.id}`);
  });

  createEffect(() => {
    loader();
    version()?.id;
    setLoaderVersion(null);
  });

  // Detect -Xmx/-Xms/-Xss in the free-text JVM args so the user sees a clear
  // conflict with the "最大内存" slider instead of an unpredictable override (#5).
  const jvmMemoryConflict = createMemo(() => {
    if (!jvmArgsText().trim()) return null;
    return (
      jvmArgsText()
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .find((s) => MEMORY_JVM_RE.test(s)) ?? null
    );
  });

  const canSubmit = (): boolean =>
    Boolean(name().trim() && version() && (loader() === "vanilla" || loaderVersion()) && !jvmMemoryConflict());

  const pickVersion = (item: ManifestVersion): void => {
    setVersion(item);
    setPicking(false);
    setQuery("");
  };

  const submit = (): void => {
    const v = version();
    if (!v) return;
    const ld = loader();
    const lv = loaderVersion();
    const mem = memory();
    const w = Number(width());
    const h = Number(height());
    create.mutate(
      {
        name: name().trim(),
        minecraftVersion: v.id,
        ...(ld !== "vanilla" && lv ? { loader: ld, loaderVersion: lv } : {}),
        memoryMaxMb: mem,
        memoryMinMb: Math.max(256, Math.floor(mem / 2)),
        ...(javaPath() ? { javaPath: javaPath() } : {}),
        ...(w >= 320 && h >= 240 ? { width: w, height: h } : {}),
        fullscreen: fullscreen(),
        ...(serverIp().trim() ? { serverIp: serverIp().trim() } : {}),
        ...(jvmArgsText().trim()
          ? { jvmArgs: jvmArgsText().split("\n").map((s) => s.trim()).filter(Boolean) }
          : {}),
      },
      {
        onSuccess: (inst) => {
          toast.success(`实例「${inst.name}」已创建，正在自动安装…`);
          props.onClose();
          props.onCreated?.(inst.id);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "创建失败"),
      },
    );
  };

  const javaOptions = createMemo(() => [
    { value: "", label: "自动选择（按版本要求）", description: "由启动器匹配所需 Java 主版本" },
    ...(java.data ?? []).map((rt) => ({
      value: rt.path,
      label: `Java ${rt.majorVersion} · ${rt.architecture}${rt.vendor ? ` · ${rt.vendor}` : ""}`,
      description: rt.path,
      disabled: rt.available === false,
    })),
  ]);

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      size="lg"
      class="create-dialog"
      icon={<AppIcon name="add" size={19} />}
      title="创建新实例"
      description="选择游戏版本、模组加载器与资源分配；创建后会立即开始自动安装。"
      busy={create.isPending}
      actions={
        <>
          <span class="create-foot">
            <Show when={version()} fallback="尚未选择版本">
              {(v) => (
                <>
                  <span>Minecraft {v().id}</span>
                  <Show when={loader() !== "vanilla" && loaderVersion()}>
                    <span class="create-foot__dot" aria-hidden="true">·</span>
                    <span>{loaderLabel(loader())} {loaderVersion()}</span>
                  </Show>
                  <span class="create-foot__dot" aria-hidden="true">·</span>
                  <span>{(memory() / 1024).toFixed(memory() % 1024 === 0 ? 0 : 1)} GB</span>
                </>
              )}
            </Show>
          </span>
          <Button variant="ghost" onClick={props.onClose} disabled={create.isPending}>取消</Button>
          <Button variant="primary" onClick={submit} disabled={!canSubmit()} loading={create.isPending}>
            {create.isPending ? "创建中…" : "创建实例"}
          </Button>
        </>
      }
    >
      <div class="create-form">
        <section class="create-field">
          <div class="create-field__head">
            <label class="create-field__label">Minecraft 版本</label>
            <span class="create-field__hint">
              <Show when={releases.data} fallback="正在加载版本列表…">
                最新正式版 {releases.data?.latest.release}
              </Show>
            </span>
          </div>
          <Show when={!picking()} fallback={
            <div class="create-picker">
              <div class="create-picker__search">
                <TextInput
                  size="sm"
                  fullWidth
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                  placeholder="搜索版本，例如 1.21 或 1.20.1"
                  aria-label="搜索 Minecraft 版本"
                  icon={<AppIcon name="search" size={15} />}
                  autofocus
                />
              </div>
              <Show
                when={filteredVersions().length > 0}
                fallback={
                  <Show when={releases.isLoading} fallback={<div class="create-picker__empty">没有匹配的版本，换个关键词试试。</div>}>
                    <div class="create-picker__list" aria-busy="true">
                      <For each={[64, 52, 72, 58, 66]}>
                        {(width) => <div class="create-version-row" aria-hidden="true"><Skeleton width={width} height={10} radius={4} /></div>}
                      </For>
                    </div>
                  </Show>
                }
              >
                <div class="create-picker__list" role="listbox" aria-label="Minecraft 版本">
                  <For each={filteredVersions()}>
                    {(item) => (
                      <button
                        type="button"
                        role="option"
                        aria-selected={version()?.id === item.id}
                        class="create-version-row"
                        data-active={version()?.id === item.id || undefined}
                        onClick={() => pickVersion(item)}
                      >
                        <span class="create-version-row__id">{item.id}</span>
                        <Show when={item.id === releases.data?.latest.release}>
                          <Badge size="sm" tone="accent">最新</Badge>
                        </Show>
                        <span class="create-version-row__type">{item.type === "release" ? "正式版" : "快照"}</span>
                        <AppIcon name="chevron_right" size={14} class="create-version-row__chev" />
                      </button>
                    )}
                  </For>
                </div>
              </Show>
              <div class="create-picker__foot">
                <Switch
                  checked={includeSnapshots()}
                  onChange={setIncludeSnapshots}
                  label="包含快照版本"
                  ariaLabel="包含快照版本"
                />
                <Show when={query().trim()}>
                  <span class="create-picker__count">显示前 {filteredVersions().length} 个匹配</span>
                </Show>
              </div>
            </div>
          }>
            <button type="button" class="create-version-selected" onClick={() => setPicking(true)}>
              <span class="create-version-selected__icon"><AppIcon name="sports_esports" size={17} /></span>
              <span class="create-version-selected__text">
                <strong>{version()?.id}</strong>
                <small>{version()?.type === "release" ? "正式版" : "快照"} · 点击更换</small>
              </span>
              <span class="create-version-selected__change">更换</span>
            </button>
          </Show>
        </section>

        <div class="create-grid">
          <section class="create-field">
            <div class="create-field__head">
              <label class="create-field__label" for="ci-name">实例名称</label>
            </div>
            <TextInput
              id="ci-name"
              size="sm"
              fullWidth
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
              placeholder="例如：生存世界 / 模组整合包"
            />
          </section>

          <section class="create-field">
            <div class="create-field__head">
              <label class="create-field__label">模组加载器</label>
            </div>
            <div class="create-chips" role="group" aria-label="模组加载器">
              <ChipToggle active={loader() === "vanilla"} onClick={() => setLoader("vanilla")}>原版</ChipToggle>
              <For each={loaders.data ?? []}>
                {(item) => (
                  <ChipToggle active={loader() === item.id} onClick={() => setLoader(item.id)}>
                    {item.displayName}
                  </ChipToggle>
                )}
              </For>
            </div>
          </section>
        </div>

        <FadeShow when={loader() !== "vanilla"}>
          <section class="create-field">
            <div class="create-field__head">
              <label class="create-field__label">加载器版本</label>
              <Show when={!loaderVersions.isPending && loaderVersions.data}>
                <span class="create-field__hint">{loaderVersions.data?.versions.length ?? 0} 个可用版本</span>
              </Show>
            </div>
            <Show
              when={version()}
              fallback={<div class="create-note">请先选择 Minecraft 版本，再选择加载器版本。</div>}
            >
              <Show
                when={!loaderVersions.isPending}
                fallback={<div class="create-note instance-inline-busy"><Spinner size={12} />正在获取 {loaderLabel(loader())} 版本列表…</div>}
              >
                <Show
                  when={(loaderVersions.data?.versions.length ?? 0) > 0}
                  fallback={
                    <div class="create-note create-note--warn">
                      未找到适用于 {version()?.id} 的 {loaderLabel(loader())} 版本，请更换 Minecraft 版本或加载器。
                    </div>
                  }
                >
                  <Select
                    options={(loaderVersions.data?.versions ?? []).map((item) => ({
                      value: item.id,
                      label: item.id,
                    }))}
                    value={loaderVersion() ?? ""}
                    onChange={(value) => setLoaderVersion(value || null)}
                    placeholder="选择加载器版本"
                    ariaLabel="加载器版本"
                  />
                </Show>
              </Show>
            </Show>
          </section>
        </FadeShow>

        <section class="create-field">
          <div class="create-field__head">
            <label class="create-field__label">最大内存</label>
            <span class="create-field__hint">{memoryAuto() ? "已开启自动分配，启动时按本机内存计算" : "最小内存将自动设为其一半"}</span>
          </div>
          <MemoryStatusCard failed={systemMemory.isError}
            snapshot={systemMemory.data}
            auto={memoryAuto()}
            recommendedMb={systemMemory.data?.recommendedMb}
            reason={systemMemory.data?.reason}
          />
          <Slider
            value={memory()}
            onChange={setMemory}
            min={512}
            max={memoryMax()}
            step={256}
            marks={sliderMarks(memoryMax())}
            format={formatMemoryMb}
            disabled={memoryAuto()}
          />
        </section>

        <section class="create-field">
          <div class="create-field__head">
            <label class="create-field__label">Java 运行时</label>
            <Show when={java.isPending}>
              <span class="create-field__hint instance-inline-busy"><Spinner size={11} />正在扫描已安装的 Java…</span>
            </Show>
          </div>
          <Select
            options={javaOptions()}
            value={javaPath()}
            onChange={setJavaPath}
            ariaLabel="Java 运行时"
            disabled={java.isPending}
          />
          <Show when={!java.isPending && (java.data ?? []).length === 0}>
            <p class="create-note">
              未检测到 Java，可到「设置 → Java 运行时」手动添加可执行文件路径。
            </p>
          </Show>
        </section>

        <section class="create-advanced">
          <button
            type="button"
            class="create-advanced__toggle"
            aria-expanded={advanced()}
            onClick={() => setAdvanced(!advanced())}
          >
            <AppIcon name="tune" size={15} />
            <span>高级选项</span>
            <span class="create-advanced__note">窗口尺寸、服务器与 JVM 参数</span>
            <AppIcon name="expand_more" size={15} class="create-advanced__chev" data-open={advanced() || undefined} />
          </button>
          <FadeShow when={advanced()}>
            <div class="create-advanced__body">
              <section class="create-field">
                <div class="create-field__head">
                  <label class="create-field__label">窗口尺寸</label>
                </div>
                <div class="create-size">
                  <TextInput
                    size="sm"
                    type="number"
                    value={width()}
                    onInput={(event) => setWidth(event.currentTarget.value)}
                    aria-label="窗口宽度"
                    min={320}
                    max={16384}
                    class="create-size__input"
                  />
                  <span class="create-size__x" aria-hidden="true">×</span>
                  <TextInput
                    size="sm"
                    type="number"
                    value={height()}
                    onInput={(event) => setHeight(event.currentTarget.value)}
                    aria-label="窗口高度"
                    min={240}
                    max={16384}
                    class="create-size__input"
                  />
                  <span class="create-size__sep" aria-hidden="true" />
                  <Switch checked={fullscreen()} onChange={setFullscreen} label="全屏启动" ariaLabel="全屏启动" />
                </div>
              </section>
              <section class="create-field">
                <div class="create-field__head">
                  <label class="create-field__label" for="ci-server">自动连接服务器</label>
                  <span class="create-field__hint">可选，启动后直接进入该服务器</span>
                </div>
                <TextInput
                  id="ci-server"
                  size="sm"
                  fullWidth
                  placeholder="mc.example.com"
                  value={serverIp()}
                  onInput={(event) => setServerIp(event.currentTarget.value)}
                />
              </section>
              <section class="create-field">
                <div class="create-field__head">
                  <label class="create-field__label" for="ci-jvm">额外 JVM 参数</label>
                  <span class="create-field__hint">每行一条；内存请用上方滑块，不要填写 -Xmx / -Xms</span>
                </div>
                <TextArea
                  id="ci-jvm"
                  rows={3}
                  fullWidth
                  value={jvmArgsText()}
                  onInput={(event) => setJvmArgsText(event.currentTarget.value)}
                  placeholder={"-XX:+UseG1GC\n-Dfml.ignoreInvalidMinecraftCertificates=true"}
                  error={
                    jvmMemoryConflict()
                      ? `「${jvmMemoryConflict()}」与「最大内存」设置冲突，请勿重复填写内存参数`
                      : undefined
                  }
                />
              </section>
            </div>
          </FadeShow>
        </section>
      </div>
      <p class="create-tip">创建后会在后台安装所选版本与加载器，可在下载页查看进度。</p>
    </Dialog>
  );
}
