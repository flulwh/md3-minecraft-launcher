import { Accordion } from "../ui";
import { AccordionSummary } from "../ui";
import { AccordionDetails } from "../ui";
import { Alert } from "../ui";
import { Autocomplete } from "../ui";
import { Box } from "../ui";
import { Button } from "../ui";
import { Chip } from "../ui";
import { Dialog } from "../ui";
import { DialogActions } from "../ui";
import { DialogContent } from "../ui";
import { DialogTitle } from "../ui";
import { MenuItem } from "../ui";
import { FormControl } from "../ui";
import { Select } from "../ui";
import { Slider } from "../ui";
import { Switch } from "../ui";
import { TextField } from "../ui";
import { ToggleButton } from "../ui";
import { ToggleButtonGroup } from "../ui";
import { Typography } from "../ui";
import { createFilterOptions } from "../ui";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { LoaderId, ManifestVersion } from "../api/types";
import { FormRow } from "../design-system/FormRow";
import {
  useCreateInstance,
  useJavaRuntimes,
  useLoaderVersions,
  useLoaders,
  useSettings,
  useVersions,
} from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { MEMORY_PRESETS_MB } from "../theme/tokens";

const filterLimit = createFilterOptions<ManifestVersion>({ limit: 120 });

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
  const java = useJavaRuntimes();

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

  const create = useCreateInstance();
  const loaderVersions = useLoaderVersions(
    () => (loader() === "vanilla" ? undefined : loader()),
    () => version()?.id,
  );

  const versionOptions = createMemo(() => {
    const rel = releases.data?.versions ?? [];
    if (!includeSnapshots()) return rel;
    return [...(snapshots.data?.versions ?? []), ...rel];
  });

  createEffect(() => {
    if (!props.open) return;
    setName("");
    setVersion(null);
    setLoader("vanilla");
    setLoaderVersion(null);
    setMemory(settings.data?.defaultMemoryMaxMb ?? 2048);
    setJavaPath("");
    setWidth("854");
    setHeight("480");
    setFullscreen(false);
    setServerIp("");
    setJvmArgsText("");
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

  return (
    <Dialog open={props.open} onClose={create.isPending ? undefined : props.onClose} maxWidth="sm" fullWidth>
      <DialogTitle>创建新实例</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 0.5, pt: 1 }}>
        <FormRow label="Minecraft 版本" htmlFor="ci-version">
          <Autocomplete
            id="ci-version"
            options={versionOptions()}
            getOptionLabel={(o) => o.id}
            filterOptions={filterLimit}
            value={version()}
            onChange={(v) => setVersion(v)}
            placeholder={releases.isPending ? "加载版本列表…" : "搜索或选择版本"}
          />
          <Show when={releases.data}>
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>
              {`最新正式版 ${releases.data?.latest.release}`}
            </Typography>
          </Show>
          <Box sx={{ display: "flex", alignItems: "center", mt: 0.5 }}>
            <Switch
              size="small"
              checked={includeSnapshots()}
              onChange={(_e: Event, checked: boolean) => setIncludeSnapshots(checked)}
              inputProps={{ "aria-label": "包含快照版本" }}
            />
            <Box component="span" sx={{ typography: "caption", color: "text.secondary" }}>包含快照版本</Box>
          </Box>
        </FormRow>

        <FormRow label="实例名称" htmlFor="ci-name">
          <TextField
            id="ci-name"
            fullWidth
            size="small"
            value={name()}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：生存世界 / 模组整合包"
          />
        </FormRow>

        <FormRow label="模组加载器">
          <ToggleButtonGroup
            exclusive
            size="small"
            value={loader()}
            onChange={(_e: Event, v: LoaderId | null) => v && setLoader(v)}
            aria-label="模组加载器"
            sx={{ flexWrap: "wrap" }}
          >
            <ToggleButton value="vanilla">原版</ToggleButton>
            <For each={loaders.data ?? []}>
              {(l) => (
                <ToggleButton value={l.id}>
                  {l.displayName}
                </ToggleButton>
              )}
            </For>
          </ToggleButtonGroup>
        </FormRow>

        <Show when={loader() !== "vanilla"}>
          <FormRow label="加载器版本">
            <Show
              when={version()}
              fallback={
                <>
                  <Autocomplete
                    disabled
                    options={[]}
                    value={null}
                    onChange={() => undefined}
                    placeholder="请先选择 Minecraft 版本"
                  />
                  <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 0.5 }}>
                    请先选择 Minecraft 版本，再选择加载器版本
                  </Typography>
                </>
              }
            >
              {(v) => (
                <Show
                  when={!loaderVersions.isPending}
                  fallback={<Alert severity="info" icon={<span />}>正在获取 {loader()} 版本列表…</Alert>}
                >
                  <>
                    <Autocomplete
                      options={(loaderVersions.data?.versions ?? []).map((x) => x.id)}
                      value={loaderVersion()}
                      onChange={(lv) => setLoaderVersion(lv)}
                      placeholder={
                        loaderVersions.data?.versions.length === 0
                          ? `未找到适用于 ${v().id} 的版本`
                          : "选择加载器版本"
                      }
                    />
                    <Show when={loaderVersions.data?.versions.length === 0}>
                      <Typography variant="caption" sx={{ color: "error.main", display: "block", mt: 0.5 }}>
                        该 Minecraft 版本可能不受此加载器支持，请更换版本或加载器
                      </Typography>
                    </Show>
                  </>
                </Show>
              )}
            </Show>
          </FormRow>
        </Show>

        <FormRow
          label="最大内存"
          description={`${memory()} MB`}
          htmlFor="ci-memory"
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Slider
              id="ci-memory"
              value={memory()}
              onChange={(_e, v) => setMemory(typeof v === "number" ? v : memory())}
              min={512}
              max={8192}
              step={256}
              marks={MEMORY_PRESETS_MB.map((m) => ({ value: m, label: `${m / 1024}G` }))}
              valueLabelDisplay="auto"
              sx={{ flex: 1, mr: 1 }}
            />
            <Chip label={`${(memory() / 1024).toFixed(memory() % 1024 === 0 ? 0 : 1)} GB`} />
          </Box>
        </FormRow>

        <FormRow label="Java 运行时" htmlFor="ci-java">
          <FormControl size="small" fullWidth>
            <Select
              id="ci-java"
              value={javaPath()}
              onChange={(e) => setJavaPath(e.target.value)}
              inputProps={{ "aria-label": "Java 运行时" }}
            >
              <MenuItem value="">自动选择（按版本要求）</MenuItem>
              <For each={java.data ?? []}>
                {(rt) => (
                  <MenuItem value={rt.path} disabled={rt.available === false}>
                    Java {rt.majorVersion} · {rt.architecture}
                    {rt.vendor ? ` · ${rt.vendor}` : ""}{rt.available === false ? " · 不可用" : ""}
                  </MenuItem>
                )}
              </For>
            </Select>
            <Typography variant="caption" color="text.secondary" sx={{ mt: .5 }}>
              {java.isPending
                ? "正在扫描已安装的 Java…"
                : (java.data ?? []).length === 0
                  ? "未检测到 Java，可到「设置 → Java 运行时」手动添加可执行文件路径（如 …\\bin\\java.exe）"
                  : " "}
            </Typography>
          </FormControl>
        </FormRow>

        <Accordion elevation={0} sx={{ bgcolor: "transparent", "&:before": { display: "none" }, border: 1, borderColor: "divider", borderRadius: 2, mt: 1 }}>
          <AccordionSummary expandIcon={<span aria-hidden>▾</span>} sx={{ typography: "subtitle2", minHeight: 44 }}>
            高级选项
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0, px: 2 }}>
            <FormRow label="窗口尺寸">
              <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                <TextField
                  size="small"
                  type="number"
                  value={width()}
                  onChange={(e) => setWidth(e.target.value)}
                  inputProps={{ min: 320, max: 16384, "aria-label": "宽度", style: { width: "96px" } }}
                />
                ×
                <TextField
                  size="small"
                  type="number"
                  value={height()}
                  onChange={(e) => setHeight(e.target.value)}
                  inputProps={{ min: 240, max: 16384, "aria-label": "高度", style: { width: "96px" } }}
                />
                <Box sx={{ ml: 1, display: "flex", alignItems: "center" }}>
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
            <FormRow label="自动连接服务器" description="可选，启动后直接进入该服务器">
              <TextField size="small" fullWidth placeholder="mc.example.com" value={serverIp()} onChange={(e) => setServerIp(e.target.value)} />
            </FormRow>
            <FormRow label="额外 JVM 参数" description="每行一条。内存请用上方「最大内存」滑块设置，不要在此填写 -Xmx/-Xms">
              <TextField
                size="small"
                fullWidth
                multiline
                rows={3}
                value={jvmArgsText()}
                onChange={(e) => setJvmArgsText(e.target.value)}
                error={Boolean(jvmMemoryConflict())}
                helperText={
                  jvmMemoryConflict()
                    ? `「${jvmMemoryConflict()}」与「最大内存」设置冲突，请勿重复填写内存参数`
                    : undefined
                }
                placeholder={"-XX:+UseG1GC\n-Dfml.ignoreInvalidMinecraftCertificates=true"}
              />
            </FormRow>
          </AccordionDetails>
        </Accordion>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={props.onClose} disabled={create.isPending}>取消</Button>
        <Button variant="contained" disabled={!canSubmit() || create.isPending} onClick={submit}>
          {create.isPending ? "创建中…" : "创建实例"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
