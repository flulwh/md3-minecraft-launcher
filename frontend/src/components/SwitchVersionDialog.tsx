import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { InstanceDto, LoaderId, ManifestVersion } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { useInstall, useLoaderVersions, useLoaders, useUpdateInstance, useVersions } from "../hooks/queries";
import { loaderLabel } from "../lib/format";
import { toast } from "../stores/toastStore";
import { Badge, Button, ChipToggle, Dialog, Switch, TextInput } from "../fabrickit";

export function SwitchVersionDialog(props: {
  instance: InstanceDto;
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const releases = useVersions({ type: "release", limit: 2000 });
  const snapshots = useVersions({ type: "snapshot", limit: 300 });
  const loaders = useLoaders();
  const update = useUpdateInstance(() => props.instance.id);
  const install = useInstall();
  const [includeSnapshots, setIncludeSnapshots] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [version, setVersion] = createSignal(props.instance.minecraftVersion);
  const [loader, setLoader] = createSignal<LoaderId>((props.instance.loader as LoaderId) || "vanilla");
  const [loaderVersion, setLoaderVersion] = createSignal<string | null>(props.instance.loaderVersion);
  const loaderVersions = useLoaderVersions(
    () => (loader() === "vanilla" ? undefined : loader()),
    () => version(),
  );

  createEffect(() => {
    if (!props.open) return;
    setQuery("");
    setIncludeSnapshots(false);
    setVersion(props.instance.minecraftVersion);
    setLoader((props.instance.loader as LoaderId) || "vanilla");
    setLoaderVersion(props.instance.loaderVersion);
  });

  const versionOptions = createMemo(() => {
    const rel = releases.data?.versions ?? [];
    const all = includeSnapshots()
      ? [...(snapshots.data?.versions ?? []), ...rel].sort((a, b) => (b.releaseTime ?? "").localeCompare(a.releaseTime ?? ""))
      : rel;
    const q = query().trim().toLowerCase();
    const filtered = q ? all.filter((item) => item.id.toLowerCase().includes(q)) : all;
    return filtered.slice(0, 40);
  });

  const unchanged = () =>
    version() === props.instance.minecraftVersion
    && loader() === props.instance.loader
    && (loader() === "vanilla" || loaderVersion() === props.instance.loaderVersion);

  const canSubmit = () => Boolean(version() && (loader() === "vanilla" || loaderVersion()) && !unchanged());

  const submit = (): void => {
    update.mutate({
      minecraftVersion: version(),
      loader: loader(),
      loaderVersion: loader() === "vanilla" ? "" : (loaderVersion() ?? ""),
    }, {
      onSuccess: () => {
        install.mutate(props.instance.id, {
          onSuccess: () => {
            props.onClose();
            toast.success(`已切换到 Minecraft ${version()} · ${loaderLabel(loader())}，正在安装文件`);
            navigate("/downloads");
          },
          onError: (err) => toast.error(err instanceof Error ? err.message : "版本已切换，但安装启动失败"),
        });
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : "版本切换失败"),
    });
  };

  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title={`切换「${props.instance.name}」的版本`}
      description="会更新实例的 Minecraft 版本和加载器，并重新安装游戏文件。存档会保留，模组可能需要自行核对。"
      icon={<AppIcon name="swap_horiz" size={20} />}
      size="md"
      actions={
        <>
          <Button variant="ghost" onClick={props.onClose}>取消</Button>
          <Button variant="primary" disabled={!canSubmit()} loading={update.isPending || install.isPending} onClick={submit}>
            切换并安装
          </Button>
        </>
      }
    >
      <div class="switch-version">
        <p class="switch-version__current">
          当前 Minecraft {props.instance.minecraftVersion} · {loaderLabel(props.instance.loader)}
          {props.instance.loaderVersion ? ` ${props.instance.loaderVersion}` : ""}
        </p>
        <TextInput
          fullWidth
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          placeholder="搜索版本，例如 1.21 或 1.20.1"
          aria-label="搜索 Minecraft 版本"
          icon={<AppIcon name="search" size={15} />}
        />
        <div class="switch-version__list" role="listbox" aria-label="Minecraft 版本">
          <For each={versionOptions()}>
            {(item: ManifestVersion) => (
              <button
                type="button"
                role="option"
                aria-selected={version() === item.id}
                class="switch-version__row"
                data-active={version() === item.id || undefined}
                onClick={() => setVersion(item.id)}
              >
                <span>{item.id}</span>
                <Show when={item.id === releases.data?.latest.release}><Badge size="sm" tone="accent">最新</Badge></Show>
                <small>{item.type === "release" ? "正式版" : "快照"}</small>
              </button>
            )}
          </For>
          <Show when={versionOptions().length === 0}>
            <p class="switch-version__empty">没有匹配的版本，换个关键词试试。</p>
          </Show>
        </div>
        <Switch checked={includeSnapshots()} onChange={setIncludeSnapshots} label="包含快照版本" ariaLabel="包含快照版本" />
        <div class="switch-version__loaders" role="group" aria-label="模组加载器">
          <ChipToggle active={loader() === "vanilla"} onClick={() => { setLoader("vanilla"); setLoaderVersion(null); }}>原版</ChipToggle>
          <For each={loaders.data ?? []}>
            {(item) => (
              <ChipToggle active={loader() === item.id} onClick={() => { setLoader(item.id); setLoaderVersion(null); }}>
                {item.displayName}
              </ChipToggle>
            )}
          </For>
        </div>
        <Show when={loader() !== "vanilla"}>
          <div class="switch-version__loader-versions">
            <Show when={!loaderVersions.isPending} fallback={<p>正在获取加载器版本…</p>}>
              <For each={(loaderVersions.data?.versions ?? []).slice(0, 12)}>
                {(item) => (
                  <ChipToggle active={loaderVersion() === item.id} onClick={() => setLoaderVersion(item.id)}>
                    {item.id}{item.stable ? "" : " · 测试"}
                  </ChipToggle>
                )}
              </For>
            </Show>
          </div>
        </Show>
      </div>
    </Dialog>
  );
}
