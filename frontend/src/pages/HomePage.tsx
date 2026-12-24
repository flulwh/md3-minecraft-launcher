import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { LinearProgress } from "../ui";
import { MenuItem } from "../ui";
import { Select } from "../ui";
import { Typography } from "../ui";
import { For, Show, createMemo, createSignal } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AccountChip } from "../components/AccountChip";
import { CreateInstanceDialog } from "../components/CreateInstanceDialog";
import { LaunchButton } from "../components/LaunchButton";
import { AnimatedListItem } from "../components/magic-ui/animated-list-item";
import { AppIcon } from "../design-system/AppIcon";
import { useDownloads, useHistorySessions, useInstances } from "../hooks/queries";
import { fmtBytes, fmtRelative, fmtSpeed, loaderLabel } from "../lib/format";
import { downloadStore } from "../stores/downloadStore";
import { launchStore } from "../stores/launchStore";

export function HomePage() {
  const navigate = useNavigate();
  const instances = useInstances();
  const downloads = useDownloads();
  const history = useHistorySessions(50);
  const [createOpen, setCreateOpen] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const launchStates = launchStore((s) => s.byInstance);
  const lastPlayedByInstance = createMemo(() => {
    const map = new Map<string, string>();
    for (const session of history.data?.sessions ?? []) {
      if (!map.has(session.instanceId)) map.set(session.instanceId, session.startedAt);
    }
    return map;
  });
  const current = createMemo(() => {
    const list = instances.data ?? [];
    const states = launchStates();
    const selected = selectedId();
    const lastPlayed = lastPlayedByInstance();
    return list.find((i) => i.id === selected)
      ?? list.find((i) => ["running", "launching", "preparing", "downloading"].includes(states[i.id]?.phase ?? ""))
      ?? list.find((i) => i.id === [...lastPlayed.keys()][0])
      ?? list[0]
      ?? null;
  });
  const recent = createMemo(() => {
    const lastPlayed = lastPlayedByInstance();
    const cur = current();
    return [...(instances.data ?? [])]
      .sort((a, b) => (lastPlayed.get(b.id) ?? b.createdAt).localeCompare(lastPlayed.get(a.id) ?? a.createdAt))
      .filter((i) => i.id !== cur?.id)
      .slice(0, 4);
  });
  const overrides = downloadStore((s) => s.overrides);
  const activeTasks = createMemo(() => Object.values(overrides()).filter((t) => t.status === "downloading"));
  const topTask = createMemo(() => [...activeTasks()].sort((a, b) => b.progressPct - a.progressPct)[0]);
  const totalSpeed = createMemo(() => activeTasks().reduce((sum, task) => sum + task.speedBps, 0));

  return (
    <Box class="fabric-home" sx={{ p: { xs: 2.5, md: 4, xl: 5 }, maxWidth: 1320, mx: "auto" }}>
      <Box class="fabric-hero" sx={{ position: "relative", overflow: "hidden", display: "flex", alignItems: "end", justifyContent: "space-between", gap: 2, mb: 3, minHeight: { xs: 180, md: 220 }, p: { xs: 2.5, md: 3.5 }, borderRadius: "8px", backgroundColor: "#e8ece5", backgroundImage: `linear-gradient(90deg, rgba(249,251,246,.98) 0%, rgba(249,251,246,.9) 26%, rgba(249,251,246,.25) 65%, transparent 100%), url("${import.meta.env.BASE_URL}images/flu-world.jpg")`, backgroundSize: "cover", backgroundPosition: "center 57%", border: "1px solid #dce3d9" }}>
        <Box sx={{ position: "relative", color: "#172219" }}>
          <Typography aria-hidden="true" sx={{ fontSize: 10, fontWeight: 700, letterSpacing: ".14em", color: "#526754", mb: 1.3 }}>FLU / MINECRAFT JAVA</Typography>
          <Typography component="h1" sx={{ fontSize: { xs: 27, md: 34 }, fontWeight: 700, letterSpacing: "-.04em", lineHeight: 1.2 }}>开始游戏</Typography>
          <Typography sx={{ color: "#3d5140", fontSize: 13, mt: .8 }}>你的实例、账户和游戏，都在这里。</Typography>
        </Box>
        <Button variant="contained" onClick={() => setCreateOpen(true)} startIcon={<AppIcon name="add" size={18} />}
          sx={{ position: "relative", flexShrink: 0, color: "#fff", bgcolor: "#293e2d", boxShadow: "none", height: 38, borderRadius: "5px", "&:hover": { bgcolor: "#1b3020", boxShadow: "none" } }}>
          新建实例
        </Button>
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 250px" }, gap: { xs: 2, lg: 3 } }}>
        <Card class="fabric-home-card fabric-home-card--current" component="section" aria-label="当前实例" sx={{ borderRadius: "6px", overflow: "hidden", boxShadow: "none", display: "flex", flexDirection: "column" }}>
          <Box sx={{ minWidth: 0, display: "flex", flexDirection: "column", flex: 1 }}>
          <Box sx={{ px: 2.5, py: 1.5, display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid", borderColor: "divider" }}>
            <Typography sx={{ fontSize: 12, fontWeight: 650, color: "text.secondary" }}>当前实例</Typography>
            <Button component={A} href="/instances" size="small" endIcon={<AppIcon name="arrow_forward" size={15} />} sx={{ color: "text.secondary", fontSize: 12 }}>管理实例</Button>
          </Box>
          <Show
            when={current()}
            fallback={
              <Box sx={{ p: 3, minHeight: 220, display: "flex", alignItems: "center", gap: 2 }}>
                <InstanceMark />
                <Box>
                  <Typography sx={{ fontWeight: 700, fontSize: 17 }}>{instances.isError ? "无法连接后端" : instances.isLoading ? "正在加载实例…" : "还没有实例"}</Typography>
                  <Typography sx={{ color: "text.secondary", fontSize: 13, mt: .7, mb: 2 }}>
                    {instances.isError ? "请确认启动器后端已启动。" : instances.isLoading ? "请稍候。" : "创建实例后即可选择版本并启动游戏。"}
                  </Typography>
                  <Show
                    when={instances.isError}
                    fallback={
                      <Button size="small" variant="contained" disabled={instances.isLoading} onClick={() => setCreateOpen(true)} startIcon={<AppIcon name="add" size={16} />}>新建实例</Button>
                    }
                  >
                    <Button size="small" variant="outlined" onClick={() => void instances.refetch()}>重新连接</Button>
                  </Show>
                </Box>
              </Box>
            }
          >
            {(cur) => (
              <Box sx={{ p: { xs: 2.5, md: 3 }, display: "flex", flexDirection: "column", flex: 1 }}>
                <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start" }}>
                  <InstanceMark />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography component="label" htmlFor="home-instance-select" sx={{ display: "block", fontSize: 11, color: "text.secondary", mb: .5 }}>选择实例</Typography>
                    <Select
                      id="home-instance-select"
                      value={cur().id}
                      onChange={(event: Event & { target: { value: string } }) => setSelectedId(event.target.value)}
                      size="small"
                      aria-label="选择要启动的实例"
                      SelectDisplayProps={{ role: "combobox", "aria-label": "选择要启动的实例" }}
                      MenuProps={{ TransitionProps: { timeout: 0 } }}
                      sx={{ maxWidth: "100%", minWidth: { xs: 180, sm: 260 }, fontSize: 16, fontWeight: 700, bgcolor: "background.paper" }}
                    >
                      <For each={instances.data ?? []}>
                        {(instance) => <MenuItem value={instance.id}>{instance.name}</MenuItem>}
                      </For>
                    </Select>
                    <Typography sx={{ color: "text.secondary", fontSize: 13, mt: .6 }}>
                      Minecraft {cur().minecraftVersion} · {loaderLabel(cur().loader)}{cur().loaderVersion ? ` ${cur().loaderVersion}` : ""}
                    </Typography>
                  </Box>
                </Box>
                <Box sx={{ display: "flex", gap: 2.5, flexWrap: "wrap", mt: 3, mb: 3 }}>
                  <Detail label="上次游玩" value={fmtRelative(lastPlayedByInstance().get(cur().id))} />
                  <Detail label="分配内存" value={fmtBytes(cur().memoryMaxMb * 1024 * 1024)} />
                  <Box><Typography sx={{ fontSize: 11, color: "text.secondary", mb: .6 }}>启动账户</Typography><AccountChip instanceId={cur().id} /></Box>
                </Box>
                <Box sx={{ mt: "auto", display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", "& .MuiButton-contained": { borderRadius: "6px", minWidth: 138, fontWeight: 700 }, "& .MuiButton-text": { borderRadius: "6px" } }}>
                  <LaunchButton instanceId={cur().id} size="large" />
                  <Button component={A} href={`/instances/${cur().id}?tab=settings`} startIcon={<AppIcon name="tune" size={17} />}>实例设置</Button>
                </Box>
              </Box>
            )}
          </Show>
          </Box>
        </Card>

        <Box class="fabric-quick-actions" component="section" aria-label="快捷操作" sx={{ px: { xs: 0, lg: 1.5 }, pt: 1, display: "flex", flexDirection: "column", gap: 1 }}>
          <Typography sx={{ fontSize: 12, color: "text.secondary", fontWeight: 700, mb: .5, px: 1 }}>快捷操作</Typography>
          <QuickLink icon="view_in_ar" title="管理实例" detail="版本、加载器与配置" to="/instances" />
          <QuickLink icon="explore" title="内容市场" detail="Mod、资源包与光影" to="/marketplace" />
          <QuickLink icon="account_circle" title="管理账户" detail="选择游戏账户" to="/accounts" />
        </Box>
      </Box>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1.5fr) minmax(260px, 1fr)" }, gap: 2, mt: 3 }}>
        <Box>
          <SectionHeading title="最近使用" action="全部实例" to="/instances" />
          <Box sx={{ borderTop: "1px solid", borderColor: "divider", overflow: "hidden" }}>
            <Show when={!instances.isError && !instances.isLoading} fallback={<EmptyRow text={instances.isError ? "实例列表暂不可用" : "正在加载实例…"} action={instances.isError ? "重试" : undefined} onClick={instances.isError ? () => void instances.refetch() : undefined} />}>
              <Show when={recent().length > 0} fallback={<EmptyRow text={current() ? "没有其他最近使用的实例" : "创建实例后会显示在这里"} />}>
                <For each={recent()}>
                  {(instance) => (
                    <AnimatedListItem>
                      <Box component={A} href={`/instances/${instance.id}`} sx={{
                        width: "100%", p: 1.75, display: "flex", gap: 1.5, alignItems: "center", textAlign: "left",
                        textDecoration: "none", borderBottom: "1px solid", borderColor: "divider", background: "transparent", color: "text.primary", cursor: "pointer",
                        "&:hover": { bgcolor: "action.hover" },
                      }}>
                        <Box sx={{ width: 35, height: 35, display: "grid", placeItems: "center", borderRadius: 1, bgcolor: "surfaceContainer", color: "primary.main" }}><AppIcon name="deployed_code" size={20} /></Box>
                        <Box sx={{ flex: 1, minWidth: 0 }}><Typography noWrap sx={{ fontSize: 13, fontWeight: 650 }}>{instance.name}</Typography><Typography sx={{ fontSize: 11.5, color: "text.secondary", mt: .25 }}>MC {instance.minecraftVersion} · {loaderLabel(instance.loader)}</Typography></Box>
                        <Typography sx={{ fontSize: 11.5, color: "text.secondary", whiteSpace: "nowrap" }}>{fmtRelative(lastPlayedByInstance().get(instance.id))}</Typography>
                        <AppIcon name="chevron_right" size={18} />
                      </Box>
                    </AnimatedListItem>
                  )}
                </For>
              </Show>
            </Show>
          </Box>
        </Box>
        <Box>
          <SectionHeading title="下载" action="查看任务" to="/downloads" />
          <Box sx={{ borderTop: "1px solid", borderColor: "divider", py: 2, minHeight: 80 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <AppIcon name="download" size={20} />
              <Box><Typography sx={{ fontSize: 13, fontWeight: 650 }}>{topTask() ? `${activeTasks().length} 个任务进行中` : downloads.isError ? "无法获取下载状态" : downloads.data ? "没有进行中的任务" : "正在获取下载状态…"}</Typography>
                <Show when={topTask()}>{(task) => <Typography sx={{ fontSize: 11.5, color: "text.secondary", mt: .3 }}>{fmtSpeed(totalSpeed())}</Typography>}</Show></Box>
            </Box>
            <Show when={topTask()}>{(task) => <LinearProgress variant="determinate" value={Math.max(0, Math.min(100, task().progressPct))} sx={{ mt: 2 }} />}</Show>
          </Box>
        </Box>
      </Box>
      <CreateInstanceDialog open={createOpen()} onClose={() => setCreateOpen(false)} onCreated={(id: string) => navigate(`/instances/${id}`)} />
    </Box>
  );
}

function InstanceMark() {
  return <Box aria-hidden sx={{ width: 52, height: 52, flexShrink: 0, borderRadius: "4px", background: "#25352b", border: "1px solid #48634d", display: "grid", placeItems: "center", color: "#c5e2b9" }}><AppIcon name="deployed_code" size={28} /></Box>;
}
function Detail(props: { label: string; value: string }) {
  return <Box><Typography sx={{ fontSize: 11, color: "text.secondary", mb: .6 }}>{props.label}</Typography><Typography sx={{ fontSize: 13, fontWeight: 600 }}>{props.value}</Typography></Box>;
}
function SectionHeading(props: { title: string; action: string; to: string }) {
  return <Box sx={{ display: "flex", alignItems: "center", mb: 1 }}><Typography component="h2" sx={{ fontSize: 15, fontWeight: 700 }}>{props.title}</Typography><Button component={A} href={props.to} size="small" sx={{ ml: "auto", color: "text.secondary", fontSize: 12 }}>{props.action}</Button></Box>;
}
function QuickLink(props: { icon: string; title: string; detail: string; to: string }) {
  return <Box component={A} href={props.to} sx={{ display: "flex", alignItems: "center", textAlign: "left", textDecoration: "none", gap: 1.25, p: 1, borderRadius: "4px", bgcolor: "transparent", color: "text.primary", cursor: "pointer", "&:hover": { bgcolor: "action.hover" } }}>
    <Box sx={{ width: 34, height: 34, flexShrink: 0, display: "grid", placeItems: "center", borderRadius: 1, bgcolor: "surfaceContainer", color: "text.secondary" }}><AppIcon name={props.icon} size={19} /></Box>
    <Box sx={{ flex: 1, minWidth: 0 }}><Typography sx={{ fontSize: 13, fontWeight: 650 }}>{props.title}</Typography><Typography sx={{ fontSize: 11.5, color: "text.secondary", mt: .2 }}>{props.detail}</Typography></Box>
    <AppIcon name="chevron_right" size={18} />
  </Box>;
}
function EmptyRow(props: { text: string; action?: string; onClick?: () => void }) {
  return <Box sx={{ px: 2, py: 2.5, display: "flex", alignItems: "center", gap: 1 }}><Typography sx={{ fontSize: 12.5, color: "text.secondary", flex: 1 }}>{props.text}</Typography><Show when={props.action}><Button size="small" onClick={() => props.onClick?.()}>{props.action}</Button></Show></Box>;
}
