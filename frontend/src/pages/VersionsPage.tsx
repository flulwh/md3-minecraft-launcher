import { NAV_NAMES } from "../lib/navNames";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, type JSX } from "solid-js";
import { FadeShow } from "../components/InstanceCover";
import { useNavigate } from "@solidjs/router";
import type { LoaderId, ManifestVersion } from "../api/types";
import { AppIcon } from "../design-system/AppIcon";
import { Button, EmptyState, ErrorState, PageHeader, SearchInput, Segmented, Select, Skeleton, Spinner, TextInput } from "../fabrickit";
import { useCreateInstance, useLoaderVersions, useSettings, useVersions } from "../hooks/queries";
import { loaderLabel } from "../lib/format";
import { toast } from "../stores/toastStore";

type VersionKind = "release" | "snapshot" | "old";

const LOADERS: LoaderId[] = ["vanilla", "fabric", "forge", "neoforge", "quilt"];
const SKELETON_ROWS = [72, 56, 64, 84, 60, 76, 68, 58, 80, 64];
const KIND_LABEL: Record<string, string> = { release: "正式版", snapshot: "快照版", old_beta: "远古 Beta", old_alpha: "远古 Alpha" };

export function VersionsPage(): JSX.Element {
  const navigate = useNavigate();
  const settings = useSettings();
  const create = useCreateInstance();
  const [kind, setKind] = createSignal<VersionKind>("release");
  const [query, setQuery] = createSignal("");
  const [selected, setSelected] = createSignal<ManifestVersion | null>(null);
  const [loader, setLoader] = createSignal<LoaderId>("vanilla");
  const [name, setName] = createSignal("");
  const releases = useVersions({ type: "release", limit: 2000 });
  const snapshots = useVersions({ type: "snapshot", limit: 400 });
  const oldBeta = useVersions({ type: "old_beta", limit: 400 });
  const oldAlpha = useVersions({ type: "old_alpha", limit: 400 });
  const loaderVersions = useLoaderVersions(
    () => (loader() === "vanilla" ? undefined : loader()),
    () => selected()?.id,
  );

  const versions = createMemo(() => {
    const current = kind();
    const list = current === "release"
      ? (releases.data?.versions ?? [])
      : current === "snapshot"
        ? (snapshots.data?.versions ?? [])
        : [...(oldBeta.data?.versions ?? []), ...(oldAlpha.data?.versions ?? [])];
    const q = query().trim().toLowerCase();
    return q ? list.filter((item) => item.id.toLowerCase().includes(q)) : list;
  });

  // Reading pending query data would suspend the whole page.
  const loaderOptions = () => (loaderVersions.isSuccess ? loaderVersions.data?.versions ?? [] : []);
  const loaderScope = () => `${selected()?.id ?? ""}|${loader()}`;
  // A manual pick only applies to the game version and loader it was made for.
  const [picked, setPicked] = createSignal<{ scope: string; id: string } | null>(null);
  const loaderVersion = createMemo(() => {
    const list = loaderOptions();
    const choice = picked();
    if (choice?.scope === loaderScope() && list.some((item) => item.id === choice.id)) return choice.id;
    return list.find((item) => item.stable)?.id ?? list[0]?.id ?? null;
  });

  createEffect(() => {
    const version = selected();
    if (version && !name().trim()) setName(`Minecraft ${version.id}`);
  });

  const loading = () => kind() === "release"
    ? releases.isLoading
    : kind() === "snapshot"
      ? snapshots.isLoading
      : oldBeta.isLoading || oldAlpha.isLoading;

  const activeQueries = () => kind() === "release" ? [releases] : kind() === "snapshot" ? [snapshots] : [oldBeta, oldAlpha];
  const loadError = () => activeQueries().find((q) => q.isError)?.error;
  const retry = (): void => { for (const q of activeQueries()) void q.refetch(); };
  let rowsRef: HTMLUListElement | undefined;

  const install = (): void => {
    const version = selected();
    if (!version || !name().trim()) return;
    const chosen = loader();
    const lv = loaderVersion();
    if (chosen !== "vanilla" && !lv) {
      toast.error("这个版本还没有可用的加载器");
      return;
    }
    const memory = settings.data?.defaultMemoryMaxMb ?? 2048;
    create.mutate(
      {
        name: name().trim(),
        minecraftVersion: version.id,
        ...(chosen !== "vanilla" && lv ? { loader: chosen, loaderVersion: lv } : {}),
        memoryMaxMb: memory,
        memoryMinMb: Math.max(256, Math.floor(memory / 2)),
        width: 854,
        height: 480,
      },
      {
        onSuccess: (instance) => {
          toast.success(`已开始安装「${instance.name}」`);
          navigate(`/instances/${instance.id}`);
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "安装失败"),
      },
    );
  };

  return (
    <div class="fabric-page page page--versions">
      <PageHeader
        title={NAV_NAMES.versions}
        description="选择正式版、快照或远古版，再决定原版或加载器。安装后会生成独立实例。"
      />
      <div class="versions-layout">
        <section class="versions-list" aria-label="版本列表">
          <div class="versions-toolbar">
            <Segmented
              value={kind()}
              onChange={(value) => {
                setKind(value as VersionKind);
                setSelected(null);
                if (rowsRef) rowsRef.scrollTop = 0;
              }}
              ariaLabel="版本类型"
              size="sm"
              options={[
                { value: "release", label: "正式版" },
                { value: "snapshot", label: "快照版" },
                { value: "old", label: "远古版" },
              ]}
            />
            <SearchInput
              class="versions-search"
              label="搜索版本号"
              value={query()}
              onInput={setQuery}
              placeholder="搜索版本号，例如 1.20.1"
            />
            <Show when={!loading() && versions().length > 0}>
              <span class="versions-count">{versions().length} 个</span>
            </Show>
          </div>
          <Switch>
            <Match when={loading()}>
              <div class="versions-rows versions-skeleton" role="status" aria-busy="true" aria-label="正在读取版本列表">
                <For each={SKELETON_ROWS}>
                  {(width) => (
                    <div class="versions-skeleton__row">
                      <Skeleton width={width} height={11} radius={4} />
                      <Skeleton width={68} height={10} radius={4} />
                    </div>
                  )}
                </For>
              </div>
            </Match>
            <Match when={versions().length === 0 && loadError()}>
              {(error) => <ErrorState error={error()} onRetry={retry} title="无法读取版本列表" />}
            </Match>
            <Match when={versions().length === 0}>
              <EmptyState
                compact
                icon={<AppIcon name="search_off" size={18} />}
                title="没有匹配的版本"
                description="换一个版本号，或切换正式版、快照和远古版。"
                action={<Show when={query()}><Button size="sm" variant="soft" onClick={() => setQuery("")}>清除搜索</Button></Show>}
              />
            </Match>
            <Match when={versions().length > 0}>
              <ul class="versions-rows" ref={rowsRef}>
                <For each={versions()}>
                  {(item) => (
                    <li>
                      <button
                        type="button"
                        class="versions-row"
                        data-active={selected()?.id === item.id || undefined}
                        aria-pressed={selected()?.id === item.id}
                        onClick={() => {
                          setSelected(item);
                          setName(`Minecraft ${item.id}`);
                        }}
                      >
                        <strong>{item.id}</strong>
                        <span>{item.releaseTime?.slice(0, 10) ?? item.type}</span>
                        <em aria-hidden="true">
                          <Show when={selected()?.id === item.id} fallback="选择"><AppIcon name="check" size={14} /></Show>
                        </em>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Match>
          </Switch>
        </section>
        <aside class="versions-side" aria-label="安装选项">
          <Show
            when={selected()}
            fallback={
              <div class="versions-placeholder">
                <span class="versions-placeholder__mark" aria-hidden="true"><AppIcon name="download" size={18} /></span>
                <strong>选择要安装的版本</strong>
                <p class="versions-empty">先在左侧选择一个版本。</p>
              </div>
            }
          >
            {(version) => (
              <>
                <header class="versions-side__head">
                  <h2>Minecraft {version().id}</h2>
                  <p>{KIND_LABEL[version().type] ?? version().type} · {version().releaseTime?.slice(0, 10) ?? "发布日期未知"}</p>
                </header>
                <div class="versions-group">
                  <span class="versions-group__label" aria-hidden="true">加载器</span>
                  <div class="versions-loaders" role="group" aria-label="加载器">
                    <For each={LOADERS}>
                      {(id) => (
                        <button
                          type="button"
                          class="versions-loader"
                          data-active={loader() === id || undefined}
                          aria-pressed={loader() === id}
                          onClick={() => setLoader(id)}
                        >
                          {loaderLabel(id)}
                        </button>
                      )}
                    </For>
                  </div>
                </div>
                <FadeShow when={loader() !== "vanilla"}>
                  <div class="versions-group">
                    <Show
                      when={loaderVersion()}
                      fallback={
                        <Show when={loaderVersions.isLoading}>
                          <div class="versions-group" aria-hidden="true">
                            <span class="versions-group__label">加载器版本</span>
                            <Skeleton width="100%" height={28} radius={6} />
                          </div>
                        </Show>
                      }
                    >
                      <Select
                        label="加载器版本"
                        ariaLabel="加载器版本"
                        value={loaderVersion() ?? ""}
                        onChange={(id) => setPicked({ scope: loaderScope(), id })}
                        options={loaderOptions().map((item) => ({ value: item.id, label: item.stable ? item.id : `${item.id} · 测试版` }))}
                      />
                    </Show>
                    <p
                      class="versions-loader-note"
                      role="status"
                      data-tone={loaderVersions.isLoading || loaderVersion() ? undefined : loaderVersions.isError ? "error" : "warn"}
                    >
                      <Show when={loaderVersions.isLoading}><Spinner size={12} /></Show>
                      <span>{loaderVersions.isLoading ? "正在匹配加载器版本" : loaderVersion() ? `将安装 ${loaderLabel(loader())} ${loaderVersion()}` : loaderVersions.isError ? "读取加载器版本失败，请检查网络后重试" : "这个游戏版本暂无该加载器"}</span>
                      <Show when={loaderVersions.isError}>
                        <Button size="sm" variant="ghost" onClick={() => void loaderVersions.refetch()}>重试</Button>
                      </Show>
                    </p>
                  </div>
                </FadeShow>
                <TextInput label="实例名称" value={name()} onInput={(event) => setName(event.currentTarget.value)} />
                <Button
                  class="versions-install"
                  variant="primary"
                  icon={<AppIcon name="download" size={16} />}
                  loading={create.isPending}
                  disabled={!name().trim() || (loader() !== "vanilla" && !loaderVersion())}
                  onClick={install}
                >
                  安装
                </Button>
              </>
            )}
          </Show>
        </aside>
      </div>
    </div>
  );
}
