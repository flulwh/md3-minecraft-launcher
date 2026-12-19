import { Box } from "../ui";
import { Button } from "../ui";
import { Card } from "../ui";
import { Chip } from "../ui";
import { CircularProgress } from "../ui";
import { Dialog } from "../ui";
import { DialogTitle } from "../ui";
import { DialogContent } from "../ui";
import { DialogActions } from "../ui";
import { Divider } from "../ui";
import { IconButton } from "../ui";
import { List } from "../ui";
import { ListItemButton } from "../ui";
import { Paper } from "../ui";
import { Typography } from "../ui";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useNavigate, useParams } from "@solidjs/router";
import type { MarketVersion } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { SectionHeader } from "../design-system/PageHeader";
import { StateView } from "../design-system/StateView";
import {
  useInstances,
  useMarketInstall,
  useMarketInstalled,
  useMarketItem,
  useMarketVersions,
} from "../hooks/queries";
import { supportsInstance } from "../lib/marketCompatibility";
import { fmtBytes, fmtDateTime, loaderLabel } from "../lib/format";
import { marketStore } from "../stores/marketStore";
import { toast } from "../stores/toastStore";

const TYPE_LABELS: Record<string, string> = {
  mod: "Mod",
  modpack: "整合包",
  resourcepack: "资源包",
  shader: "光影",
  world: "存档",
};

function VersionRow(props: {
  v: MarketVersion;
  onInstall: (v: MarketVersion) => void;
  installing: boolean;
  installed: boolean;
  updating: boolean;
  disabled: boolean;
}) {
  return (
    <Box sx={{ p: 1.5, display: "flex", flexDirection: "column", gap: 0.75 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          {props.v.versionName}
        </Typography>
        <Typography variant="caption" sx={{ color: "text.secondary" }}>
          {fmtBytes(props.v.fileSize)}
        </Typography>
        <Button
          size="small"
          variant={props.installed ? "outlined" : "contained"}
          color={props.installed ? "success" : "primary"}
          disabled={props.installing || props.installed || props.disabled}
          title={props.disabled ? "此版本不支持所选实例" : undefined}
          startIcon={
            props.installing ? (
              <CircularProgress size={14} color="inherit" />
            ) : (
              <AppIcon name={props.installed ? "check_circle" : "download"} size={16} />
            )
          }
          onClick={() => props.onInstall(props.v)}
        >
          {props.installing ? "安装中…" : props.installed ? "已安装" : props.updating ? "更新到该版本" : "安装"}
        </Button>
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap" }}>
        <For each={props.v.minecraftVersions}>
          {(mc) => <Chip size="small" label={`MC ${mc}`} sx={{ height: 20, fontSize: 11 }} />}
        </For>
        <For each={props.v.loaders ?? (props.v.loader ? [props.v.loader] : [])}>
          {(loader) => <Chip size="small" label={loaderLabel(loader)} sx={{ height: 20, fontSize: 11 }} />}
        </For>
      </Box>
      <Box
        sx={{
          typography: "caption",
          color: "text.secondary",
          display: "flex",
          alignItems: "center",
          gap: 1,
        }}
      >
        <Typography component="span" noWrap sx={{ minWidth: 0, overflow: "hidden", "text-overflow": "ellipsis" }}>
          {props.v.fileName}
        </Typography>
        <Show when={props.v.releaseDate}>
          <Box component="span" sx={{ ml: "auto" }}>
            {fmtDateTime(props.v.releaseDate!)}
          </Box>
        </Show>
      </Box>
    </Box>
  );
}

export function MarketDetailPage() {
  const params = useParams<{ id: string }>();
  const id = () => params.id;
  const navigate = useNavigate();
  const store = marketStore();
  const instancesQ = useInstances();
  const itemQ = useMarketItem(id);
  const versionsQ = useMarketVersions(id);

  const installMutation = useMarketInstall();
  const installedQ = useMarketInstalled(() => store.instanceId ?? undefined);
  const adapterInstance = () => instancesQ.data?.find((i) => i.id === store.instanceId);

  const [showAll, setShowAll] = createSignal(false);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [pending, setPending] = createSignal<MarketVersion | null>(null);

  const item = () => itemQ.data;
  const versions = () => versionsQ.data;
  const installed = () => installedQ.data;

  // Derive the effective version/loader for filtering, mirroring the market bar.
  const isLoaderDriven = createMemo(() => item()?.type === "mod" || item()?.type === "modpack");
  const mcVersion = createMemo(() =>
    store.clearVersion
      ? store.version || undefined
      : store.version || adapterInstance()?.minecraftVersion || undefined,
  );
  const loader = createMemo(
    () =>
      (store.loader !== ""
        ? store.loader
        : isLoaderDriven() && adapterInstance() && adapterInstance()!.loader !== "vanilla"
          ? adapterInstance()!.loader
          : "") || undefined,
  );

  const compatible = createMemo(() => {
    let list = versions() ?? [];
    if (!showAll()) {
      if (mcVersion()) list = list.filter((v) => v.minecraftVersions.includes(mcVersion()!));
      if (loader() && isLoaderDriven()) {
        list = list.filter((v) => (v.loaders ?? (v.loader ? [v.loader] : [])).includes(loader()!));
      }
      const inst = adapterInstance();
      if (inst && item()?.type === "mod") {
        list = list.filter((v) => supportsInstance(v, item()!.type, inst));
      }
    }
    return list;
  });
  const hidingSome = createMemo(() => !showAll() && versionCount(versions() ?? []) !== compatible().length);

  const installedFiles = createMemo(
    () =>
      new Set(
        (installed() ?? [])
          .filter((e) => e.provider === "modrinth" && e.projectId === id())
          .map((e) => e.fileUrl),
      ),
  );
  // Installed-state matching is per-project (UX #2): browsing another version of
  // an installed project should offer "update to this version", not "install".
  const projectInstalled = createMemo(
    () =>
      id() !== undefined && (installed() ?? []).some((e) => e.provider === "modrinth" && e.projectId === id()),
  );

  const runInstall = (v: MarketVersion, instanceId: string, instanceName: string): void => {
    if (!id()) return;
    setPending(v);
    installMutation.mutate(
      {
        instanceId,
        provider: "modrinth",
        projectId: id(),
        versionId: v.id,
      },
      {
        onSuccess: () => {
          toast.success(`已安装到「${instanceName}」`);
          setPending(null);
        },
        onError: (err) => {
          const msg =
            err && typeof err === "object" && "code" in err
              ? friendlyError((err as { code: string; message: string }).code, (err as { message: string }).message)
              : err instanceof Error
                ? err.message
                : "安装失败";
          toast.error(msg);
          setPending(null);
        },
      },
    );
  };

  const onInstallClick = (v: MarketVersion): void => {
    const inst = adapterInstance();
    if (!inst) {
      if (!instancesQ.data || instancesQ.data.length === 0) {
        toast.warning("请先创建一个实例");
        return;
      }
      setPending(v);
      setPickerOpen(true);
      return;
    }
    runInstall(v, inst.id, inst.name);
  };

  return (
    <Box component="section" sx={{ p: { xs: 2.5, md: 4 }, maxWidth: 1280, mx: "auto" }}>
      <Button
        size="small"
        startIcon={<AppIcon name="arrow_back" size={18} />}
        onClick={() => navigate(-1)}
        sx={{ mb: 1 }}
      >
        返回市场
      </Button>

      <StateView loading={itemQ.isLoading} error={itemQ.error} onRetry={() => void itemQ.refetch()}>
        <Show when={item()}>
          {(current) => (
            <>
              <Card sx={{ p: 2.5, display: "flex", gap: 2 }}>
                <Show
                  when={current().iconUrl}
                  fallback={
                    <Box
                      sx={{
                        width: 72,
                        height: 72,
                        borderRadius: 2,
                        flexShrink: 0,
                        bgcolor: "surfaceContainerHigh",
                        color: "text.secondary",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <AppIcon name="extension" size={34} />
                    </Box>
                  }
                >
                  <Box
                    component="img"
                    src={current().iconUrl}
                    alt=""
                    loading="lazy"
                    sx={{
                      width: 72,
                      height: 72,
                      borderRadius: 2,
                      objectFit: "cover",
                      flexShrink: 0,
                    }}
                  />
                </Show>
                <Box sx={{ minWidth: 0 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                    <Typography variant="h5" sx={{ fontWeight: 600 }}>
                      {current().name}
                    </Typography>
                    <Chip size="small" label={TYPE_LABELS[current().type] ?? current().type} />
                    {current().provider === "modrinth" && <Chip size="small" label="Modrinth" />}
                  </Box>
                  <Show when={current().author}>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                      作者：{current().author}
                    </Typography>
                  </Show>
                  <Box
                    sx={{
                      typography: "caption",
                      color: "text.secondary",
                      mt: 0.5,
                      display: "flex",
                      alignItems: "center",
                      gap: 0.5,
                    }}
                  >
                    <AppIcon name="download" size={14} />
                    {current().downloads.toLocaleString("zh-CN")} 次下载
                  </Box>
                </Box>
              </Card>

              <Show when={current().description}>
                <Paper variant="outlined" sx={{ mt: 2, p: 2 }}>
                  <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-wrap" }}>
                    {current().description}
                  </Typography>
                </Paper>
              </Show>

              {["modpack", "world"].includes(current().type) && (
                <Paper variant="outlined" sx={{ mt: 2, p: 2, bgcolor: "warning.container" }}>
                  <Typography variant="body2">
                    该类型（{TYPE_LABELS[current().type] ?? current().type}）暂不支持直接安装到单个实例。
                  </Typography>
                </Paper>
              )}

              <Divider sx={{ my: 2.5 }} />
              <SectionHeader
                title="可用版本"
                icon="inventory_2"
                trailing={
                  <Typography variant="caption" sx={{ color: "text.disabled" }}>
                    {compatible().length} 个版本
                  </Typography>
                }
              />

              <Show when={adapterInstance() && !showAll() && (mcVersion() || loader())}>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    flexWrap: "wrap",
                    mb: 1.5,
                    p: 1,
                    borderRadius: 1,
                    bgcolor: "surfaceContainerLow",
                  }}
                >
                  <Typography variant="body2" color="text.secondary">
                    已按实例「{adapterInstance()!.name}」适配：
                  </Typography>
                  <Show when={mcVersion()}>
                    <Chip size="small" color="primary" label={`MC ${mcVersion()}`} />
                  </Show>
                  <Show when={loader()}>
                    <Chip size="small" color="primary" label={loaderLabel(loader()!)} />
                  </Show>
                  <Box sx={{ flex: 1 }} />
                  <Button size="small" onClick={() => setShowAll(true)}>
                    查看全部 {versionCount(versions() ?? [])} 个版本
                  </Button>
                </Box>
              </Show>
              <Show when={showAll()}>
                <Box sx={{ mb: 1.5 }}>
                  <Button size="small" onClick={() => setShowAll(false)}>
                    返回「已适配实例」版本
                  </Button>
                </Box>
              </Show>

              <StateView
                loading={versionsQ.isLoading}
                error={versionsQ.error}
                onRetry={() => void versionsQ.refetch()}
                empty={compatible().length === 0}
                emptyTitle={hidingSome() ? "没有适配该实例的版本" : "暂无可用版本"}
                emptyDescription={hidingSome() ? "可点击右上角查看全部版本" : undefined}
              >
                <Card variant="outlined" sx={{ overflow: "hidden" }}>
                  <For each={compatible()}>
                    {(v, i) => (
                      <Box>
                        {i() > 0 && <Divider />}
                        <VersionRow
                          v={v}
                          installing={installMutation.isPending && pending()?.id === v.id}
                          installed={installedFiles().has(v.fileUrl)}
                          updating={projectInstalled() && !installedFiles().has(v.fileUrl)}
                          disabled={Boolean(item() && (["modpack", "world"].includes(item()!.type) || (adapterInstance() && !supportsInstance(v, item()!.type, adapterInstance()!))))}
                          onInstall={onInstallClick}
                        />
                      </Box>
                    )}
                  </For>
                </Card>
              </StateView>
            </>
          )}
        </Show>
      </StateView>

      <Dialog open={pickerOpen()} onClose={() => setPickerOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>选择要安装到的实例</DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <List dense sx={{ maxHeight: 320, overflow: "auto" }}>
            <For each={instancesQ.data ?? []}>
              {(inst) => (
                <ListItemButton
                  disabled={!pending() || !item() || !supportsInstance(pending()!, item()!.type, inst) || installMutation.isPending}
                  onClick={() => {
                    const p = pending();
                    if (!p) return;
                    setPickerOpen(false);
                    store.setInstance(inst.id);
                    runInstall(p, inst.id, inst.name);
                  }}
                >
                  <Box sx={{ mr: 1.5, display: "flex" }}>
                    <AppIcon name="widgets" size={18} />
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" noWrap>
                      {inst.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      MC {inst.minecraftVersion} · {loaderLabel(inst.loader)}
                      {pending() && item() && !supportsInstance(pending()!, item()!.type, inst) ? " · 不兼容" : ""}
                    </Typography>
                  </Box>
                </ListItemButton>
              )}
            </For>
          </List>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPickerOpen(false)} size="small">
            取消
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

function versionCount(list: MarketVersion[]): number {
  return list.length;
}

function friendlyError(code: string, message: string): string {
  if (message.includes("Already installed")) return "该文件已安装到此实例";
  if (code === "CHECKSUM_MISMATCH") return `校验失败：${message}`;
  if (code === "DOWNLOAD_FAILED") return `下载失败：${message}`;
  return message || "安装失败";
}