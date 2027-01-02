import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Button, EmptyState, ErrorState, Skeleton } from "../fabrickit";
import { CreateInstanceDialog } from "../components/CreateInstanceDialog";
import { useHistorySessions, useInstances, useMarketHome, useNews } from "../hooks/queries";
import { uiStore } from "../stores/uiStore";
import type { NewsEntry } from "../api/newsApi";
import { OfficialMore } from "../features/OfficialGroup";
import { HomeStatsPanel } from "../features/OfficialPanels";

const TIPS = [
  "F3 + G 可以显示区块边界。",
  "按住 Shift 可以把物品放进潜影盒，再放进箱子。",
  "底部启动条可以随时换账户和实例，不必回到首页。",
  "整合包会生成独立实例，不会覆盖你现在的存档。",
  "缺 Java 时，启动条上的“下载 Java”会按当前版本补齐运行时。",
  "联机页可以先查看服务器在线人数，再决定是否进入。",
];

function openExternal(url: string): void {
  if (window.launcher?.openExternal) void window.launcher.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

function NewsImage(props: { entry: NewsEntry; large?: boolean }): JSX.Element {
  const [failed, setFailed] = createSignal(false);
  return (
    <Show
      when={props.entry.imageUrl && !failed()}
      fallback={
        <div
          class="home-news__fallback"
          style={{ "background-image": `url("${import.meta.env.BASE_URL}images/flu-world.webp")` }}
          aria-hidden="true"
        />
      }
    >
      <img
        class={props.large ? "home-news__cover" : "home-news__thumb"}
        src={props.entry.imageUrl!}
        alt=""
        loading={props.large ? "eager" : "lazy"}
        decoding="async"
        onError={() => setFailed(true)}
      />
    </Show>
  );
}

export function HomePage(): JSX.Element {
  const navigate = useNavigate();
  const news = useNews();
  const packs = useMarketHome(() => ({ type: "modpack" }));
  const [createOpen, setCreateOpen] = createSignal(false);
  const [tipIndex, setTipIndex] = createSignal(0);
  const hotPacks = createMemo(() => (packs.data?.popular?.length ? packs.data.popular : packs.data?.featured ?? []).slice(0, 5));
  const instances = useInstances();
  const history = useHistorySessions(8);
  const recent = createMemo(() => {
    const list = instances.data ?? [];
    const ids = [...new Set((history.data?.sessions ?? []).map((session) => session.instanceId))];
    return ids.map((id) => list.find((item) => item.id === id)).filter((item): item is NonNullable<typeof item> => Boolean(item)).slice(0, 6);
  });

  return (
    <div class="home-board">
      <section class="board-card home-news" aria-labelledby="home-news-title">
        <header class="board-card__head">
          <div>
            <h1 id="home-news-title">Minecraft 动态</h1>
            <p>官方版本与更新日志</p>
          </div>
        </header>

        <Show when={!news.isLoading} fallback={<div class="home-news__loading"><Skeleton height={148} /><Skeleton height={18} width="46%" /></div>}>
          <Show
            when={!news.isError && news.data?.featured}
            fallback={
              <Show
                when={news.isError}
                fallback={<EmptyState compact title="暂时没有动态" description="连上网络后会显示最新的 Java 版更新。" />}
              >
                <ErrorState error={news.error} title="无法读取 Minecraft 动态" onRetry={() => void news.refetch()} />
              </Show>
            }
          >
            {(featured) => (
              <>
                <button type="button" class="home-news__feature" onClick={() => openExternal(featured().articleUrl)}>
                  <NewsImage entry={featured()} large />
                  <span class="home-news__copy">
                    <span class="home-news__meta">
                      <span class="home-news__tag" data-kind={featured().kind}>{featured().kindLabel}</span>
                      <time dateTime={featured().date}>{shortDate(featured().date)}</time>
                    </span>
                    <strong>{featured().title}</strong>
                    <span class="home-news__excerpt">{featured().excerpt || "查看这次更新的官方说明。"}</span>
                    <Show when={featured().highlights.length > 0}>
                      <span class="home-news__highlights">
                        <For each={featured().highlights}>{(item) => <span>{item}</span>}</For>
                      </span>
                    </Show>
                  </span>
                </button>

                <div class="home-news__list">
                  <For each={news.data?.entries ?? []}>
                    {(entry) => (
                      <button type="button" class="home-news__row" onClick={() => openExternal(entry.articleUrl)}>
                        <NewsImage entry={entry} />
                        <span class="home-news__tag" data-kind={entry.kind}>{entry.kindLabel}</span>
                        <span class="home-news__row-title">{entry.title}</span>
                        <time dateTime={entry.date}>{shortDate(entry.date)}</time>
                      </button>
                    )}
                  </For>
                </div>
              </>
            )}
          </Show>
        </Show>
      </section>

      <aside class="home-board__side">
        <section class="board-card home-packs" aria-labelledby="home-packs-title">
          <header class="board-card__head">
            <div>
              <h2 id="home-packs-title">热门整合包</h2>
              <p>来自当前内容源的热门推荐</p>
            </div>
            <A href="/marketplace?type=modpack">全部</A>
          </header>
          <Show when={!packs.isLoading} fallback={<div class="home-packs__loading"><Skeleton height={42} /><Skeleton height={42} /><Skeleton height={42} /></div>}>
            <Show
              when={hotPacks().length > 0}
              fallback={<EmptyState compact title="还没有整合包推荐" description="打开下载页后可以按版本筛选整合包。" />}
            >
              <div class="home-packs__list">
                <For each={hotPacks()}>
                  {(item) => (
                    <A class="home-packs__item" href={`/marketplace/item/${encodeURIComponent(item.id)}?from=modpack`}>
                      <Show when={item.iconUrl} fallback={<span class="home-packs__icon" aria-hidden="true"><AppIcon name="package_2" size={18} /></span>}>
                        <img class="home-packs__icon" src={item.iconUrl!} alt="" />
                      </Show>
                      <span>
                        <strong>{item.name}</strong>
                        <small>{item.description || item.author || "查看整合包详情并安装"}</small>
                      </span>
                    </A>
                  )}
                </For>
              </div>
            </Show>
          </Show>
        </section>

        <section class="board-card home-tip" aria-labelledby="home-tip-title">
          <header class="board-card__head">
            <h2 id="home-tip-title">小提示</h2>
            <button type="button" class="home-tip__next" onClick={() => setTipIndex((index) => (index + 1) % TIPS.length)}>
              换一条
            </button>
          </header>
          <p>{TIPS[tipIndex()]}</p>
        </section>
      </aside>

      <Show when={recent().length > 0}>
        <section class="board-card home-recent" aria-labelledby="home-recent-title">
          <header class="board-card__head">
            <h2 id="home-recent-title">最近游玩</h2>
          </header>
          <div class="home-recent__list">
            <For each={recent()}>
              {(instance) => (
                <button
                  type="button"
                  class="board-link"
                  onClick={() => {
                    uiStore.getState().setCurrentInstance(instance.id);
                    navigate(`/instances/${instance.id}`);
                  }}
                >
                  <span><strong>{instance.name}</strong><small>Minecraft {instance.minecraftVersion}</small></span>
                  <AppIcon name="chevron_right" size={16} />
                </button>
              )}
            </For>
          </div>
        </section>
      </Show>

      <HomeStatsPanel />

      <OfficialMore page="home" label="启动工具" />

      <div class="home-board__shortcuts">
        <section class="board-card" aria-labelledby="home-quick-title">
          <header class="board-card__head">
            <h2 id="home-quick-title">快速开始</h2>
          </header>
          <button type="button" class="board-link" onClick={() => setCreateOpen(true)}>
            <span><strong>安装新版本</strong><small>正式版、快照与各类加载器</small></span>
            <AppIcon name="chevron_right" size={16} />
          </button>
          <A class="board-link" href="/marketplace?type=modpack">
            <span><strong>下载整合包</strong><small>从市场安装整套玩法</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/downloads">
            <span><strong>查看下载任务</strong><small>游戏文件、资源与安装进度</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
        </section>

        <section class="board-card" aria-labelledby="home-featured-title">
          <header class="board-card__head">
            <div>
              <h2 id="home-featured-title">精选</h2>
              <p>常用 Mod、性能优化与画面</p>
            </div>
          </header>
          <div class="home-featured">
            <A href="/marketplace?type=mod">实用 Mod</A>
            <A href="/marketplace/search?q=performance&type=mod">性能优化</A>
            <A href="/marketplace?type=shader">光影与资源包</A>
          </div>
          <A class="board-link" href="/marketplace?type=resourcepack">
            <span><strong>资源包与材质</strong><small>材质、声音与字体</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
        </section>

        <section class="board-card" aria-labelledby="home-settings-title">
          <header class="board-card__head">
            <h2 id="home-settings-title">常用设置</h2>
          </header>
          <A class="board-link" href="/settings">
            <span><strong>游戏设置</strong><small>内存、Java、窗口与启动参数</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/settings?tab=appearance">
            <span><strong>外观</strong><small>主题、密度与动态效果</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/accounts">
            <span><strong>账户</strong><small>微软、LittleSkin 与离线身份</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
        </section>
      </div>

      <CreateInstanceDialog
        open={createOpen()}
        onClose={() => setCreateOpen(false)}
        onCreated={(id: string) => navigate(`/instances/${id}`)}
      />
    </div>
  );
}
