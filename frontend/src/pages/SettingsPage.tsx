import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { Chip } from "../ui";
import { CircularProgress } from "../ui";
import { FormControl } from "../ui";
import { IconButton } from "../ui";
import { List } from "../ui";
import { ListItemButton } from "../ui";
import { ListItemIcon } from "../ui";
import { MenuItem } from "../ui";
import { Select } from "../ui";
import { Slider } from "../ui";
import { Stack } from "../ui";
import { TextField } from "../ui";
import { Tooltip } from "../ui";
import { Typography } from "../ui";
import { useColorScheme } from "../ui";
import { createEffect, createSignal, For, type JSX } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { FormRow } from "../design-system/FormRow";
import { PageHeader } from "../design-system/PageHeader";
import { useJavaRuntimes, useJavaScan, useJavaAdd, useJavaRemove, useSaveSettings, useSettings } from "../hooks/queries";
import { toast } from "../stores/toastStore";
import { uiStore, type ThemeMode, type MotionPreference } from "../stores/uiStore";
import { APP_VERSION } from "../theme/tokens";
import { useMotionPreferences } from "../motion";
import type { SettingsPayload } from "../api/types";
import { SystemLogPanel } from "../components/SystemLogPanel";

const SECTIONS = [
  { key: "general", icon: "settings", label: "常规" },
  { key: "appearance", icon: "palette", label: "外观" },
  { key: "java", icon: "coffee", label: "Java" },
  { key: "downloads", icon: "download", label: "下载" },
  { key: "advanced", icon: "code", label: "高级" },
  { key: "logs", icon: "article", label: "日志" },
] as const;

export function SettingsPage() {
  const motion = useMotionPreferences();
  const settings = useSettings();
  const save = useSaveSettings();
  const [memory, setMemory] = createSignal<number>(2048);
  const [concurrency, setConcurrency] = createSignal<number>(8);
  const [jvmArgsText, setJvmArgsText] = createSignal("");
  const [mirrorMode, setMirrorMode] = createSignal<SettingsPayload["mirrorMode"]>("auto");
  const [dirty, setDirty] = createSignal(false);

  createEffect(() => {
    const data = settings.data;
    if (!data) return;
    setMemory(data.defaultMemoryMaxMb ?? 2048);
    setConcurrency(data.downloadConcurrency ?? 8);
    setJvmArgsText((data.extraJvmArgs ?? []).join("\n"));
    setMirrorMode(data.mirrorMode ?? "auto");
    setDirty(false);
  });

  const markDirty = (): void => { setDirty(true); };

  const saveAll = (): void => {
    save.mutate(
      {
        defaultMemoryMaxMb: memory(),
        downloadConcurrency: concurrency(),
        extraJvmArgs: jvmArgsText().split("\n").map((s) => s.trim()).filter(Boolean),
        mirrorMode: mirrorMode(),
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

  return (
    <Box class="fabric-page fabric-page--settings" sx={{ p: 3, maxWidth: 1080, mx: "auto", pb: dirty() ? 10 : 3 }}>
      <PageHeader title="设置" description={`启动器版本 v${APP_VERSION}`} />

      <Box sx={{ display: "flex", gap: 3, alignItems: "flex-start" }}>
        <Card
          sx={{
            width: 168,
            flexShrink: 0,
            position: "sticky",
            top: 24,
            p: 1,
            bgcolor: "surfaceContainerLow",
          }}
        >
          <List dense disablePadding>
            <For each={SECTIONS}>
              {(s) => (
                <ListItemButton
                  onClick={() => document.getElementById(`sec-${s.key}`)?.scrollIntoView({ behavior: motion.reduce ? "auto" : "smooth", block: "start" })}
                  sx={{ borderRadius: 2 }}
                >
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    <AppIcon name={s.icon} size={19} />
                  </ListItemIcon>
                  <Typography variant="body2">{s.label}</Typography>
                </ListItemButton>
              )}
            </For>
          </List>
        </Card>

        <Stack spacing={2} sx={{ flex: 1, minWidth: 0 }}>
          <Section id="sec-general" icon="settings" title="常规">
            <FormRow label="默认最大内存" description="新建实例时的默认内存分配">
              <Box sx={{ pr: 3 }}>
                <Slider
                  value={memory()}
                  onChange={(_e, v) => {
                    setMemory(v);
                    markDirty();
                  }}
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
              </Box>
            </FormRow>
          </Section>

          <AppearanceSection />

          <JavaSection />

          <Section id="sec-downloads" icon="download" title="下载">
            <FormRow label="并发下载数" description={`${concurrency()} 个并行连接`}>
              <Box sx={{ pr: 3 }}>
                <Slider
                  value={concurrency()}
                  onChange={(_e, v) => {
                    setConcurrency(v);
                    markDirty();
                  }}
                  min={1}
                  max={64}
                  step={1}
                  marks={[
                    { value: 1, label: "1" },
                    { value: 16, label: "16" },
                    { value: 32, label: "32" },
                    { value: 64, label: "64" },
                  ]}
                  valueLabelDisplay="auto"
                />
              </Box>
            </FormRow>
            <FormRow label="镜像源" description="选择 Minecraft 资源下载的镜像源">
              <FormControl size="small" sx={{ minWidth: 200 }}>
                <Select
                  size="small"
                  value={mirrorMode()}
                  onChange={(e) => {
                    setMirrorMode(e.target.value as SettingsPayload["mirrorMode"]);
                    markDirty();
                  }}
                  aria-label="镜像源"
                >
                  <MenuItem value="auto">
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <AppIcon name="swap_horiz" size={16} />
                      <span>自动（官方优先，镜像回退）</span>
                    </Stack>
                  </MenuItem>
                  <MenuItem value="official">
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <AppIcon name="public" size={16} />
                      <span>官方源</span>
                    </Stack>
                  </MenuItem>
                  <MenuItem value="bmclapi">
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <AppIcon name="cloud_download" size={16} />
                      <span>BMCLAPI 镜像（国内加速）</span>
                    </Stack>
                  </MenuItem>
                </Select>
              </FormControl>
            </FormRow>
          </Section>

          <Section id="sec-advanced" icon="code" title="高级">
            <FormRow label="全局 JVM 参数" description="附加到所有实例，每行一条">
              <TextField
                size="small"
                multiline
                rows={4}
                fullWidth
                value={jvmArgsText()}
                onChange={(e) => {
                  setJvmArgsText(e.target.value);
                  markDirty();
                }}
                placeholder={"-XX:+UseG1GC"}
              />
            </FormRow>
          </Section>

          <LogSection />
        </Stack>
      </Box>

      {dirty() && (
        <Box
          sx={{
            position: "fixed",
            bottom: 44,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 1300,
            bgcolor: "surfaceContainerHighest",
            borderRadius: 1000,
            px: 2,
            py: 1,
            display: "flex",
            alignItems: "center",
            gap: 1.5,
            boxShadow: 3,
          }}
        >
          <Typography variant="caption">有未保存的更改</Typography>
          <Button size="small" onClick={() => settings.refetch()}>
            放弃
          </Button>
          <Button size="small" variant="contained" disabled={save.isPending} onClick={saveAll}>
            {save.isPending ? "保存中…" : "保存"}
          </Button>
        </Box>
      )}
    </Box>
  );
}

function Section(props: { id: string; icon: string; title: string; children: JSX.Element }) {
  return (
    <Card component="section" id={props.id} sx={{ p: 2.5, scrollMarginTop: 24 }} aria-label={props.title}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, mb: 0.5 }}>
        <AppIcon name={props.icon} size={20} />
        <Typography variant="h6">{props.title}</Typography>
      </Box>
      {props.children}
    </Card>
  );
}

function AppearanceSection() {
  const mode = uiStore((s) => s.mode);
  const setMode = uiStore((s) => s.setMode);
  const { setMode: applyMode } = useColorScheme();
  const motionPreference = uiStore((s) => s.motionPreference);
  const setMotionPreference = uiStore((s) => s.setMotionPreference);

  const options: Array<{ value: ThemeMode; icon: string; label: string }> = [
    { value: "system", icon: "brightness_auto", label: "跟随系统" },
    { value: "light", icon: "light_mode", label: "浅色" },
    { value: "dark", icon: "dark_mode", label: "深色" },
  ];

  return (
    <Section id="sec-appearance" icon="palette" title="外观">
      <FormRow label="主题模式" description="偏好保存在本机，立即生效">
        <Box sx={{ display: "flex", gap: 1 }}>
          <For each={options}>
            {(opt) => (
              <Button
                size="small"
                variant={mode() === opt.value ? "contained" : "outlined"}
                startIcon={<AppIcon name={opt.icon} size={17} filled={mode() === opt.value} />}
                onClick={() => {
                  setMode(opt.value);
                  void applyMode(opt.value);
                }}
                aria-pressed={mode() === opt.value}
              >
                {opt.label}
              </Button>
            )}
          </For>
        </Box>
      </FormRow>
      <FormRow label="动态效果" description="控制已适配的页面、列表和确认弹窗；系统减少动态效果设置优先。">
        <Select size="small" value={motionPreference()} onChange={(event) => setMotionPreference(event.target.value as MotionPreference)}
          aria-label="动态效果" sx={{ minWidth: 180 }}>
          <MenuItem value="full">完整</MenuItem>
          <MenuItem value="balanced">平衡（默认）</MenuItem>
          <MenuItem value="reduced">减少</MenuItem>
          <MenuItem value="off">关闭</MenuItem>
        </Select>
      </FormRow>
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

  const handleAdd = async () => {
    const p = manualPath().trim();
    if (!p) return;
    setAddStatus("validating");
    setAddError("");
    try {
      await addJava.mutateAsync(p);
      setAddStatus("success");
      setManualPath("");
      toast.success("Java 路径已添加");
      setTimeout(() => setAddStatus("idle"), 2000);
    } catch (err) {
      setAddStatus("error");
      setAddError(err instanceof Error ? err.message : "验证失败，路径无效");
    }
  };

  const handleRemove = async (path: string) => {
    try {
      await removeJava.mutateAsync(path);
      toast.success("已移除");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "移除失败");
    }
  };

  const handleScan = (deep: boolean) => {
    scan.mutate(deep, {
      onSuccess: (r) => {
        const stats = r.stats;
        if (!stats) {
          toast.success(`扫描完成，发现 ${r.runtimes.length} 个 Java 运行时`);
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
        toast.success(`${deep ? "深度扫描" : "扫描"}完成，发现 ${r.runtimes.length} 个 Java 运行时（${parts.join(" · ")}）`);
      },
      onError: () => toast.error(deep ? "深度扫描失败" : "扫描失败"),
    });
  };

  return (
    <Section id="sec-java" icon="coffee" title="Java 运行时">
      <Box sx={{ display: "flex", alignItems: "center", mb: 1.5 }}>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          列出 {runtimes().length} 个运行时（含不可用的手动路径）· 启动时按 Minecraft 版本要求自动匹配
        </Typography>
        <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 0.5, flexShrink: 0 }}>
          <Tooltip title="深度扫描全部磁盘：遍历所有挂载盘查找 Java（较慢，受时间预算限制）">
            <span>
              <Button
                size="small"
                variant="outlined"
                onClick={() => handleScan(true)}
                disabled={scan.isPending}
                startIcon={<AppIcon name="hard_drive" size={16} />}
                sx={{ whiteSpace: "nowrap" }}
              >
                深度扫描
              </Button>
            </span>
          </Tooltip>
          <Tooltip title="重新扫描系统中的 Java">
            <span>
              <IconButton
                aria-label="扫描 Java"
                onClick={() => handleScan(false)}
                disabled={scan.isPending}
              >
                {scan.isPending ? <CircularProgress size={18} /> : <AppIcon name="refresh" size={20} />}
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      </Box>

      {scan.data?.stats && (
        <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mb: 1 }}>
          {`上次扫描：${scan.data.stats.deep ? "深度" : "快速"} · 耗时 ${(scan.data.stats.durationMs / 1000).toFixed(1)}s · 候选 ${scan.data.stats.candidates} · 实测 ${scan.data.stats.probed} · 缓存 ${scan.data.stats.cached}${scan.data.stats.dirsScanned !== undefined ? ` · 目录 ${scan.data.stats.dirsScanned}` : ""}${scan.data.stats.deepScanTimedOut ? " · 触及时间上限" : ""}`}
        </Typography>
      )}

      {/* Manual path input */}
      <Box sx={{ display: "flex", gap: 1, mb: 2 }}>
        <TextField
          size="small"
          fullWidth
          placeholder="输入 Java 可执行文件路径，如 C:\Program Files\Eclipse Adoptium\jdk-21.0.3.9-hotspot\bin\java.exe"
          value={manualPath()}
          onChange={(e) => {
            setManualPath(e.target.value);
            if (addStatus() !== "idle") setAddStatus("idle");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleAdd();
          }}
          error={addStatus() === "error"}
          helperText={addStatus() === "error" ? addError() : addStatus() === "success" ? "验证通过，已添加" : ""}
          disabled={addJava.isPending}
        />
        <Tooltip title="验证路径并添加">
          <span>
            <Button
              variant="contained"
              onClick={handleAdd}
              disabled={!manualPath().trim() || addJava.isPending}
              sx={{ minWidth: 80, flexShrink: 0 }}
            >
              {addJava.isPending ? <CircularProgress size={18} /> : "添加"}
            </Button>
          </span>
        </Tooltip>
      </Box>

      {java.isLoading ? (
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          正在读取已检测的运行时…
        </Typography>
      ) : runtimes().length === 0 ? (
        <Typography variant="body2" sx={{ color: "text.secondary", py: 1.5 }}>
          未检测到 Java。请安装 Java（如 Adoptium Temurin）后点击右上角刷新，或手动输入路径添加。
        </Typography>
      ) : (
        <Box sx={{ border: 1, borderColor: "divider", borderRadius: 2, overflowX: "hidden" }}>
          <For each={runtimes()}>
            {(rt, idx) => (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "64px 90px 70px 1fr auto auto",
                  alignItems: "center",
                  gap: 1.5,
                  px: 1.75,
                  py: 1,
                  borderBottom: idx() < runtimes().length - 1 ? 1 : 0,
                  borderColor: "divider",
                  typography: "caption",
                }}
              >
                <Chip size="small" color="primary" variant="outlined" label={`Java ${rt.majorVersion}${rt.available === false ? " · 不可用" : ""}`} />
                <span>{rt.architecture}</span>
                <Chip size="small" variant="outlined" label={rt.source === "system" ? "系统" : rt.source === "managed" ? "托管" : "手动"} sx={{ justifySelf: "start" }} />
                <Tooltip title={rt.path}>
                  <span style={{ overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap", direction: "rtl", "text-align": "left", color: "text.secondary" }}>
                    {rt.path}
                  </span>
                </Tooltip>
                <span style={{ color: "text.disabled" }}>{rt.vendor ?? ""}</span>
                {rt.source === "explicit" && (
                  <Tooltip title="移除此路径">
                    <IconButton
                      size="small"
                      onClick={() => handleRemove(rt.path)}
                      disabled={removeJava.isPending}
                    >
                      <AppIcon name="delete" size={16} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            )}
          </For>
        </Box>
      )}
    </Section>
  );
}

function LogSection() {
  return (
    <Section id="sec-logs" icon="article" title="客户端日志">
      <SystemLogPanel />
    </Section>
  );
}
