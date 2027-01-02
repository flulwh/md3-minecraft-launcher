import { NAV_NAMES } from "../lib/navNames";
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Button, EmptyState, Skeleton } from "../fabrickit";
import { motionAllows } from "../fluid/prefs";
import { LazyCreateInstanceDialog } from "../layout/deferredUi";
import { useHistorySessions, useInstances, useMarketHome, useNews } from "../hooks/queries";
import { uiStore } from "../stores/uiStore";
import { marketStore } from "../stores/marketStore";
import { OfficialMore } from "../features/OfficialGroup";
import { HomeStatsPanel } from "../features/OfficialPanels";
import { HomeHero, MarketShortcuts, NewsCarousel, NewsImage, RecentActivity, openExternal, shortDate, swapIn, topItems } from "./HomeSections";

const TIPS = [
  "F3 + G 可以显示区块边界。",
  "按住 Shift 可以把物品放进潜影盒，再放进箱子。",
  "侧栏的方块菜单里有版本、下载、联机、工作室和工具箱。",
  "整合包会生成独立实例，不会覆盖你现在的存档。",
  "缺 Java 时，启动按钮下拉菜单里的“下载 Java”会按当前版本补齐运行时。",
  "联机页可以先查看服务器在线人数，再决定是否进入。",
];

export function HomePage(): JSX.Element {
  const navigate = useNavigate();
  const news = useNews();
  const packs = useMarketHome(() => ({ type: "modpack" }));
  // Same key as the shell prefetch, so the mod shortcut costs no extra request.
  const mixed = useMarketHome(() => ({ provider: marketStore().provider }));
  const topMod = createMemo(() => [...topItems(mixed.data), ...(mixed.data?.featured ?? [])].find((item) => item.type === "mod"));
  const [createOpen, setCreateOpen] = createSignal(false);
  const [tipIndex, setTipIndex] = createSignal(0);
  let tip: HTMLParagraphElement | undefined;
  const nextTip = (): void => {
    setTipIndex((index) => (index + 1) % TIPS.length);
    swapIn(tip);
  };
  const hotPacks = createMemo(() => topItems(packs.data).slice(0, 5));
  const instances = useInstances();
  const history = useHistorySessions(20);
  const recent = createMemo(() => {
    const list = instances.data ?? [];
    const ids = [...new Set((history.data?.sessions ?? []).map((session) => session.instanceId))];
    return ids.map((id) => list.find((item) => item.id === id)).filter((item): item is NonNullable<typeof item> => Boolean(item)).slice(0, 6);
  });

  let tools: HTMLDivElement | undefined;
  const showTools = (): void => {
    const toggle = tools?.querySelector<HTMLButtonElement>(".official-more__toggle");
    if (toggle?.getAttribute("aria-expanded") !== "true") toggle?.click();
    tools?.scrollIntoView?.({ block: "start", behavior: motionAllows() ? "smooth" : "auto" });
    toggle?.focus({ preventScroll: true });
  };

  return (
    <div class="dusk-home">
      <div class="dusk-stage">
      <HomeHero instances={instances.data ?? []} lastPlayed={history.data?.sessions?.[0]?.instanceId} loading={instances.isLoading} onCreate={() => setCreateOpen(true)} onTools={showTools} />

      <div class="dusk-row">
        <NewsCarousel feed={news.data} loading={news.isLoading} failed={news.isError} error={news.error} onRetry={() => void news.refetch()} />
        <MarketShortcuts pack={hotPacks()[0]} mod={topMod()} />
        <RecentActivity instances={instances.data ?? []} sessions={history.data?.sessions ?? []} loading={instances.isLoading || history.isLoading} />
      </div>
      </div>

      <div class="dusk-lower dusk-lower--main">
        <Show when={news.isLoading || (news.data?.entries.length ?? 0) > 0}>
          <section class="board-card home-news-board" aria-labelledby="home-more-news-title">
            <header class="board-card__head">
              <div>
                <h2 id="home-more-news-title">更多版本动态</h2>
                <p>官方版本与更新日志</p>
              </div>
            </header>
            <div class="dusk-news-list" aria-busy={news.isLoading}>
              <Show when={news.isLoading}>
                <For each={[0, 1, 2, 3, 4, 5]}>{() => <Skeleton height={36} />}</For>
              </Show>
              <For each={news.data?.entries ?? []}>
                {(entry) => (
                  <button type="button" class="dusk-news-list__row" title={entry.title} onClick={() => openExternal(entry.articleUrl)}>
                    <NewsImage entry={entry} class="dusk-news-list__thumb" />
                    <span class="dusk-news-list__tag" data-kind={entry.kind}>{entry.kindLabel}</span>
                    <span class="dusk-news-list__title">{entry.title}</span>
                    <time dateTime={entry.date}>{shortDate(entry.date)}</time>
                  </button>
                )}
              </For>
            </div>
          </section>
        </Show>

        <section class="board-card home-packs" aria-labelledby="home-packs-title">
          <header class="board-card__head">
            <div>
              <h2 id="home-packs-title">整合包推荐</h2>
              <p>来自当前内容源的热门推荐</p>
            </div>
            <A href="/marketplace?type=modpack">全部 <AppIcon name="chevron_right" size={13} /></A>
          </header>
          <Show when={!packs.isLoading} fallback={<div class="home-packs__loading" role="status" aria-label="正在读取整合包推荐"><For each={[0, 1, 2, 3, 4]}>{() => <Skeleton height={40} />}</For></div>}>
            <Show
              when={hotPacks().length > 0}
              fallback={
                <EmptyState
                  compact
                  title={packs.isError ? "无法读取整合包推荐" : "还没有整合包推荐"}
                  description={packs.isError ? "检查网络后重试，或到市场页浏览。" : "打开市场后可以按版本筛选整合包。"}
                  action={packs.isError ? <Button size="sm" onClick={() => void packs.refetch()}>重新加载</Button> : undefined}
                />
              }
            >
              <div class="home-packs__list">
                <For each={hotPacks()}>
                  {(item) => {
                    const [broken, setBroken] = createSignal(false);
                    return (
                    <A class="home-packs__item" title={item.description || item.name} href={`/marketplace/item/${encodeURIComponent(item.id)}?from=modpack`}>
                      <Show when={!broken() && item.iconUrl} fallback={<span class="home-packs__icon" aria-hidden="true"><AppIcon name="package_2" size={18} /></span>}>
                        <img class="home-packs__icon" src={item.iconUrl!} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
                      </Show>
                      <span>
                        <strong>{item.name}</strong>
                        <small>{item.description || item.author || "查看整合包详情并安装"}</small>
                      </span>
                    </A>
                    );
                  }}
                </For>
              </div>
            </Show>
          </Show>
        </section>

        <section class="board-card home-tip" aria-labelledby="home-tip-title">
          <header class="board-card__head">
            <h2 id="home-tip-title">小提示</h2>
            <button type="button" class="home-tip__next" onClick={nextTip}>
              换一条
            </button>
          </header>
          <p ref={tip} aria-live="polite">{TIPS[tipIndex()]}</p>
        </section>
      </div>

      <Show when={recent().length > 0}>
        <section class="board-card dusk-recent" aria-labelledby="home-recent-title">
          <header class="board-card__head">
            <h2 id="home-recent-title">最近游玩</h2>
          </header>
          <div class="dusk-recent__list">
            <For each={recent()}>
              {(instance) => (
                <button
                  type="button"
                  class="board-link"
                  title={instance.name}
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

      <div class="dusk-tools-anchor" ref={tools}><OfficialMore page="home" label="启动工具" /></div>

      <div class="dusk-lower dusk-lower--links">
        <section class="board-card" aria-labelledby="home-quick-title">
          <header class="board-card__head">
            <h2 id="home-quick-title">快速开始</h2>
          </header>
          <A class="board-link" href="/versions">
            <span><strong>{NAV_NAMES.versions}</strong><small>正式版、快照与各类加载器</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/marketplace?type=modpack">
            <span><strong>下载整合包</strong><small>从市场安装整套玩法</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/marketplace?type=chinese">
            <span><strong>汉化</strong><small>汉化资源包与中文翻译 Mod</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/downloads">
            <span><strong>{NAV_NAMES.downloads}</strong><small>游戏文件、资源与安装进度</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
        </section>

        <section class="board-card" aria-labelledby="home-featured-title">
          <header class="board-card__head">
            <h2 id="home-featured-title">精选</h2>
          </header>
          <A class="board-link" href="/marketplace?type=mod">
            <span><strong>实用 Mod</strong><small>常用功能与玩法扩展</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/marketplace/search?q=performance&type=mod">
            <span><strong>性能优化</strong><small>提升帧率，减少卡顿</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/marketplace?type=shader">
            <span><strong>光影</strong><small>光照、阴影与水面效果</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/marketplace?type=resourcepack">
            <span><strong>资源包</strong><small>材质、声音与字体</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
        </section>

        <section class="board-card" aria-labelledby="home-settings-title">
          <header class="board-card__head">
            <h2 id="home-settings-title">常用设置</h2>
          </header>
          <A class="board-link" href="/settings">
            <span><strong>{NAV_NAMES.settings}</strong><small>内存、Java、窗口与启动参数</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/settings?tab=appearance">
            <span><strong>外观</strong><small>主题、密度与动态效果</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/accounts">
            <span><strong>{NAV_NAMES.accounts}</strong><small>微软、LittleSkin 与离线身份</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
          <A class="board-link" href="/help">
            <span><strong>{NAV_NAMES.help}</strong><small>常见问题与使用说明</small></span>
            <AppIcon name="chevron_right" size={16} />
          </A>
        </section>
      </div>

      <LazyCreateInstanceDialog
        when={createOpen()}
        open={createOpen()}
        onClose={() => setCreateOpen(false)}
        onCreated={(id: string) => navigate(`/instances/${id}`)}
      />
    </div>
  );
}
