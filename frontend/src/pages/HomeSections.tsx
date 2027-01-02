import { NAV_NAMES } from "../lib/navNames";
import { createEffect, createMemo, createSignal, For, Index, onCleanup, Show, type JSX } from "solid-js";
import { A, useNavigate } from "@solidjs/router";
import { Box } from "../ui";
import type { NewsEntry, NewsFeed } from "../api/newsApi";
import type { HistorySession, InstanceDto, MarketHome, MarketItemSummary } from "../api/types";
import { InstanceCover } from "../components/InstanceCover";
import { LaunchButton } from "../components/LaunchButton";
import { AppIcon } from "../design-system/AppIcon";
import { MenuItem, MenuSeparator } from "../fabrickit";
import { animateSurface } from "../fluid/compositor";
import { motionAllows, motionDuration, popStyle } from "../fluid/prefs";
import { useInstanceReadiness, useJavaEnsure } from "../hooks/queries";
import { duskImage, Glyph, GrassBlock, loaderLine, pickInstance, Popover, refract, runQuickFeature, usePopover } from "../layout/duskUi";
import { usePageActive } from "../layout/pageActivity";
import { fmtBytes, fmtDuration, fmtRelative } from "../lib/format";
import { launchStore } from "../stores/launchStore";
import { toast } from "../stores/toastStore";
import { uiStore } from "../stores/uiStore";

export function SectionHeader(props: { title: string; trailing?: JSX.Element }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", mb: 1.5 }}>
      <Box sx={{ typography: "subtitle2", color: "text.secondary" }}>{props.title}</Box>
      {props.trailing && <Box sx={{ ml: "auto" }}>{props.trailing}</Box>}
    </Box>
  );
}

export function openExternal(url: string): void {
  if (window.launcher?.openExternal) void window.launcher.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

/** Replays a short entrance when text changes in place. */
export function swapIn(node: Element | undefined): void {
  if (!node) return;
  const from: Keyframe = popStyle() === "smooth" ? { opacity: 0, translate: "0 4px" } : { opacity: 0 };
  animateSurface(node, from, popStyle() === "smooth" ? { opacity: 1, translate: "0 0" } : { opacity: 1 }, "glide", 280);
}

export function shortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

export function NewsImage(props: { entry: NewsEntry; class: string }): JSX.Element {
  const [failed, setFailed] = createSignal(false);
  return (
    <img
      class={props.class}
      src={!failed() && props.entry.imageUrl ? props.entry.imageUrl : duskImage("card-news")}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

const QUICK_FEATURES = [
  { id: "N009", label: "进入世界", icon: "grass" },
  { id: "N010", label: "进入服务器", icon: "public" },
  { id: "N012", label: "修复实例", icon: "build" },
  { id: "N014", label: "固定实例", icon: "star" },
  { id: "N075", label: "全部停止", icon: "stop" },
] as const;

function HeroLaunch(props: { instance: InstanceDto; onTools: () => void }): JSX.Element {
  const navigate = useNavigate();
  const readiness = useInstanceReadiness(() => props.instance.id);
  const ensureJava = useJavaEnsure();
  const ready = () => readiness.data?.ready === true;
  const missing = () => readiness.data?.items.find((item) => !item.ok);
  const downloadJava = (): void => {
    ensureJava.mutate(props.instance.minecraftVersion, {
      onSuccess: (result) => {
        toast.success(result.downloaded ? `已下载并检测 Java ${result.runtime.majorVersion}` : `已找到 Java ${result.runtime.majorVersion}`);
        void readiness.refetch();
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : "Java 准备失败"),
    });
  };

  return (
    <>
      <LaunchButton
        instanceId={props.instance.id}
        size="large"
        moreIcon="expand_more"
        clusterClass="lq lq-launch lq-pressable"
        clusterRef={refract}
        icon={<Glyph name="play" />}
        extra={(close) => {
          const run = (fn: () => void) => () => { close(); fn(); };
          return (
            <>
              <div class="dusk-launch-status" role="status" data-tone={ready() ? "ok" : "warn"}>
                <strong><AppIcon name={ready() ? "check_circle" : "info"} size={15} />{ready() ? "已就绪" : missing()?.label ?? "检查启动条件"}</strong>
                <small>Java {readiness.data?.requiredJava ?? "—"} · 内存 {fmtBytes(props.instance.memoryMaxMb * 1024 * 1024)}</small>
              </div>
              <Show when={missing()?.action === "java"}>
                <MenuItem icon={<AppIcon name="coffee" size={16} />} disabled={ensureJava.isPending} onSelect={run(downloadJava)}>下载 Java</MenuItem>
              </Show>
              <Show when={missing()?.action === "account"}>
                <MenuItem icon={<AppIcon name="person_add" size={16} />} onSelect={run(() => navigate("/accounts"))}>添加账户</MenuItem>
              </Show>
              <MenuSeparator />
              <For each={QUICK_FEATURES}>
                {(item) => <MenuItem icon={<AppIcon name={item.icon} size={16} />} onSelect={run(() => void runQuickFeature(item.id, navigate))}>{item.label}</MenuItem>}
              </For>
              <MenuSeparator />
              <MenuItem icon={<AppIcon name="download" size={16} />} onSelect={run(() => navigate("/versions"))}>{NAV_NAMES.versions}</MenuItem>
              <MenuItem icon={<AppIcon name="settings" size={16} />} onSelect={run(() => navigate(`/instances/${props.instance.id}?tab=settings`))}>实例设置</MenuItem>
              <MenuItem icon={<AppIcon name="tune" size={16} />} onSelect={run(props.onTools)}>启动工具</MenuItem>
              <MenuSeparator />
            </>
          );
        }}
      />
      <Show when={missing() || ensureJava.isPending}>
        <p class="dusk-hero__warn" role="status">
          <AppIcon name="info" size={14} />
          <span>{ensureJava.isPending ? "正在准备 Java…" : missing()?.label}</span>
          <Show when={missing()?.action === "java" && !ensureJava.isPending}><button type="button" onClick={downloadJava}>下载 Java</button></Show>
          <Show when={missing()?.action === "account"}><A href="/accounts">添加账户</A></Show>
        </p>
      </Show>
    </>
  );
}

export function HomeHero(props: { instances: InstanceDto[]; lastPlayed?: string; loading: boolean; onCreate: () => void; onTools: () => void }): JSX.Element {
  const navigate = useNavigate();
  const selectedId = uiStore((state) => state.currentInstanceId);
  const phases = launchStore((state) => state.byInstance);
  const current = createMemo(() => pickInstance(props.instances, selectedId(), props.lastPlayed, phases()));
  const picker = usePopover();
  const go = (to: string) => { picker.close(); navigate(to); };

  return (
    <section class="dusk-hero" aria-labelledby="dusk-hero-title">
      <div class="dusk-hero__copy">
        <h1 id="dusk-hero-title" class="dusk-hero__title">Minecraft</h1>
        <p class="dusk-hero__tagline">让想象，超越方块</p>
        <span class="dusk-hero__rule" aria-hidden="true" />
        <div class="dusk-hero__actions">
          <Show
            when={current()}
            fallback={
              <div class="launch-cluster lq lq-launch lq-pressable" ref={refract}>
                <button type="button" class="dusk-launch-empty" disabled={props.loading} onClick={() => props.onCreate()}>
                  <Glyph name="play" />
                  <span>{props.loading ? "正在读取…" : "新建实例"}</span>
                </button>
                <button type="button" class="launch-cluster__more" aria-label={NAV_NAMES.versions} title={NAV_NAMES.versions} onClick={() => navigate("/versions")}>
                  <AppIcon name="expand_more" size={17} />
                </button>
              </div>
            }
          >
            {(instance) => <HeroLaunch instance={instance()} onTools={props.onTools} />}
          </Show>
        </div>
      </div>

      <div class="dusk-switcher">
        <Show
          when={current()}
          fallback={
            <Show
              when={!props.loading}
              fallback={
                <div class="lq lq-card dusk-switcher__card" aria-hidden="true">
                  <GrassBlock />
                  <span class="dusk-switcher__text"><i class="home-skel" /><i class="home-skel home-skel--short" /></span>
                </div>
              }
            >
              <A href="/versions" class="lq lq-card lq-pressable dusk-switcher__card">
                <GrassBlock />
                <span class="dusk-switcher__text"><strong>安装游戏</strong><small>选择版本与加载器</small></span>
                <AppIcon name="chevron_right" size={18} />
              </A>
            </Show>
          }
        >
          {(instance) => (
            <>
              <button
                type="button"
                role="combobox"
                class="lq lq-card lq-pressable dusk-switcher__card"
                ref={refract}
                aria-label="切换当前实例"
                aria-haspopup="listbox"
                aria-expanded={picker.open()}
                title={instance().name}
                onClick={picker.toggle}
              >
                <GrassBlock />
                <span class="dusk-switcher__text"><strong>{instance().minecraftVersion}</strong><small>{loaderLine(instance())}</small></span>
                <AppIcon name="chevron_right" size={18} />
              </button>
              <Popover open={picker.open()} onClose={picker.close} label="实例" class="dusk-switcher__pop">
                <p class="dusk-pop__label">切换当前实例</p>
                <div class="dusk-switcher__list" role="listbox" aria-label="切换当前实例">
                  <For each={props.instances}>
                    {(item) => (
                      <button
                        type="button"
                        role="option"
                        class="dusk-pop__row"
                        aria-selected={item.id === instance().id}
                        title={item.name}
                        onClick={() => { uiStore.getState().setCurrentInstance(item.id); picker.close(); }}
                      >
                        <span>{item.name}</span>
                        <small>{item.minecraftVersion} · {loaderLine(item)}</small>
                      </button>
                    )}
                  </For>
                </div>
                <div class="dusk-pop__sep" />
                <button type="button" class="dusk-pop__row" onClick={() => go(`/instances/${instance().id}`)}><AppIcon name="settings" size={16} /><span>管理当前实例</span></button>
                <button type="button" class="dusk-pop__row" onClick={() => go("/instances")}><AppIcon name="widgets" size={16} /><span>{NAV_NAMES.instances}</span></button>
                <button type="button" class="dusk-pop__row" onClick={() => { picker.close(); props.onCreate(); }}><AppIcon name="add" size={16} /><span>新建实例</span></button>
              </Popover>
            </>
          )}
        </Show>
      </div>
    </section>
  );
}

const CAROUSEL_MS = 7000;

function NewsCopy(props: { title: string; excerpt: string; date?: string; action: string }): JSX.Element {
  return (
    <span class="dusk-news__copy">
      <strong title={props.title}>{props.title}</strong>
      <span class="dusk-news__excerpt">{props.excerpt}</span>
      <span class="dusk-news__meta">
        <Show when={props.date}><time dateTime={props.date}>{shortDate(props.date!)}</time></Show>
        <span class="dusk-news__more">{props.action} <AppIcon name="arrow_forward" size={14} /></span>
      </span>
    </span>
  );
}

export function NewsCarousel(props: { feed?: NewsFeed; loading: boolean; error: unknown; failed: boolean; onRetry: () => void }): JSX.Element {
  const slides = createMemo(() => {
    const featured = props.feed?.featured;
    if (!featured) return [];
    return [featured, ...(props.feed?.entries ?? []).filter((entry) => entry.id !== featured.id)].slice(0, 4);
  });
  const [index, setIndex] = createSignal(0);
  const [paused, setPaused] = createSignal(false);
  const active = usePageActive();
  const at = () => (slides().length ? index() % slides().length : 0);
  let root: HTMLElement | undefined;
  let ghost: HTMLElement | undefined;
  const go = (next: number) => {
    const count = slides().length;
    if (!count) return;
    const target = (next + count) % count;
    if (target === at()) return;
    const copy = root?.querySelector<HTMLElement>("button.dusk-news__slide > .dusk-news__copy");
    const hadFocus = copy?.parentElement === document.activeElement;
    ghost?.remove();
    if (root && copy && motionAllows()) {
      // The outgoing copy lingers briefly so the two slides cross-fade.
      const layer = document.createElement("div");
      layer.className = "dusk-news__slide dusk-news__ghost";
      layer.setAttribute("aria-hidden", "true");
      layer.setAttribute("data-no-reveal", "");
      layer.append(copy.cloneNode(true));
      root.append(layer);
      ghost = layer;
      window.setTimeout(() => layer.remove(), motionDuration(220));
    }
    setIndex(target);
    if (hadFocus) root?.querySelector<HTMLElement>("button.dusk-news__slide")?.focus({ preventScroll: true });
  };

  createEffect(() => {
    if (slides().length < 2 || paused() || !active()) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && motionAllows()) go(at() + 1);
    }, CAROUSEL_MS);
    onCleanup(() => window.clearInterval(timer));
  });

  return (
    <section
      ref={root}
      class="lq lq-art dusk-art dusk-news"
      aria-labelledby="home-news-title"
      aria-roledescription="轮播"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocusIn={() => setPaused(true)}
      onFocusOut={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false); }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") go(at() - 1);
        if (event.key === "ArrowRight") go(at() + 1);
      }}
    >
      <img class="dusk-art__img" src={duskImage("card-news")} alt="" decoding="async" draggable={false} /><span class="dusk-art__shade" aria-hidden="true" />
      <h2 id="home-news-title" class="dusk-news__label"><i aria-hidden="true" />最新资讯</h2>
      <Show
        when={!props.loading}
        fallback={
          <div class="dusk-news__slide" role="status" aria-label="正在读取资讯">
            <span class="dusk-news__copy dusk-news__loading" aria-hidden="true">
              <i class="home-skel home-skel--title" />
              <i class="home-skel" />
              <i class="home-skel home-skel--short" />
              <i class="home-skel home-skel--meta" />
            </span>
          </div>
        }
      >
        <Show
          when={!props.failed && slides()[at()]}
          keyed
          fallback={
            <button type="button" class="dusk-news__slide" onClick={() => props.onRetry()}>
              <NewsCopy
                title={props.failed ? "无法读取资讯" : "暂时没有资讯"}
                excerpt={props.failed && props.error instanceof Error ? props.error.message : "连上网络后会显示最新的 Java 版更新"}
                action="重新加载"
              />
            </button>
          }
        >
          {(entry) => (
            <button type="button" class="dusk-news__slide" data-no-reveal="" onClick={() => openExternal(entry.articleUrl)}>
              <NewsCopy title={entry.title} excerpt={entry.excerpt || entry.highlights[0] || `Minecraft ${entry.version} ${entry.kindLabel}`} date={entry.date} action="查看详情" />
            </button>
          )}
        </Show>
      </Show>
      <Show when={!props.failed && slides().length > 1}>
        <div class="dusk-news__dots">
          <Index each={slides()}>
            {(entry, i) => (
              <button type="button" aria-label={`第 ${i + 1} 条：${entry().title}`} aria-current={at() === i ? "true" : undefined} onClick={() => go(i)} />
            )}
          </Index>
        </div>
      </Show>
    </section>
  );
}

export function topItems(home: MarketHome | undefined): MarketItemSummary[] {
  return home?.popular?.length ? home.popular : home?.featured ?? [];
}

function compactCount(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)} 亿次`;
  if (value >= 10_000) return `${Math.round(value / 10_000)} 万次`;
  return `${value} 次`;
}

function Shortcut(props: { href: string; icon: "cube" | "mods"; title: string; text: string; image: string; item?: MarketItemSummary }): JSX.Element {
  const live = () => props.item?.name;
  const hint = () => (props.item ? `热门：${props.item.name}${props.item.downloads > 0 ? ` · ${compactCount(props.item.downloads)}下载` : ""}` : undefined);
  return (
    <A href={props.href} class="lq lq-art dusk-art dusk-shortcut" title={hint()}>
      <img class="dusk-art__img" src={duskImage(props.image)} alt="" decoding="async" draggable={false} /><span class="dusk-art__shade" aria-hidden="true" />
      <Glyph name={props.icon} />
      <span class="dusk-shortcut__text">
        <strong>{props.title}</strong>
        <small class="dusk-shortcut__sub">{props.text}</small>
        <Show when={live()}><small class="dusk-shortcut__live">{live()}</small></Show>
      </span>
      <span class="dusk-shortcut__go"><AppIcon name="chevron_right" size={18} /></span>
    </A>
  );
}

export function MarketShortcuts(props: { pack?: MarketItemSummary; mod?: MarketItemSummary }): JSX.Element {
  return (
    <nav class="dusk-shortcuts" aria-label="内容快捷入口">
      <Shortcut href="/marketplace?type=modpack" icon="cube" title="热门整合包" text="一键体验精选内容" image="card-pack" item={props.pack} />
      <Shortcut href="/marketplace?type=mod" icon="mods" title="模组市场" text="发现更多可能" image="card-market" item={props.mod} />
    </nav>
  );
}

interface Activity { key: string; at: number; title: string; verb: string; crashed?: boolean; detail: string; instance: InstanceDto }

export function buildActivity(instances: InstanceDto[], sessions: HistorySession[], limit = 3): Activity[] {
  const byId = new Map(instances.map((item) => [item.id, item]));
  const items: Activity[] = [];
  for (const session of sessions) {
    const instance = byId.get(session.instanceId);
    const at = Date.parse(session.startedAt);
    if (!instance || Number.isNaN(at)) continue;
    const crashed = Boolean(session.crashReason) || /crash/i.test(session.status);
    const played = session.endedAt ? Date.parse(session.endedAt) - at : 0;
    items.push({
      key: `s-${session.id}`,
      at,
      instance,
      title: crashed ? `「${instance.name}」异常退出` : `你启动了「${instance.name}」`,
      verb: crashed ? "异常退出" : "已启动",
      crashed,
      detail: played >= 1000 ? `${fmtRelative(at)} · 游玩 ${fmtDuration(played)}` : fmtRelative(at),
    });
  }
  for (const instance of instances) {
    const at = Date.parse(instance.installedAt ?? instance.createdAt);
    if (Number.isNaN(at)) continue;
    items.push({
      key: `i-${instance.id}`,
      at,
      instance,
      title: `你${instance.installedAt ? "安装" : "创建"}了「${instance.name}」`,
      verb: instance.installedAt ? "已安装" : "已创建",
      detail: fmtRelative(at),
    });
  }
  return items.sort((a, b) => b.at - a.at).slice(0, limit);
}

const THUMBS = ["instances", "market", "multiplayer", "versions", "studio", "home"];
const thumbFor = (id: string): string => THUMBS[[...id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 997, 7) % THUMBS.length]!;

export function RecentActivity(props: { instances: InstanceDto[]; sessions: HistorySession[]; loading: boolean }): JSX.Element {
  const navigate = useNavigate();
  const items = createMemo(() => buildActivity(props.instances, props.sessions));
  const blanks = () => Array.from({ length: 3 - (props.loading ? 0 : items().length) }, (_, i) => i);
  return (
    <section class="lq lq-dock dusk-activity" aria-labelledby="dusk-activity-title">
      <header class="dusk-activity__head">
        <h2 id="dusk-activity-title"><Glyph name="bars" />游戏动态</h2>
        <A href="/studio?tab=insights">{NAV_NAMES.insights} <AppIcon name="chevron_right" size={13} /></A>
      </header>
      <ul class="dusk-activity__list" aria-busy={props.loading}>
        <Show when={!props.loading}>
          <For each={items()}>
            {(item) => (
              <li>
                <button
                  type="button"
                  title={item.title}
                  onClick={() => {
                    uiStore.getState().setCurrentInstance(item.instance.id);
                    navigate(`/instances/${item.instance.id}`);
                  }}
                >
                  <Show when={item.instance.iconPath} fallback={<img class="dusk-activity__thumb" src={duskImage(thumbFor(item.instance.id))} alt="" decoding="async" draggable={false} />}>
                    <InstanceCover size="sm" name={item.instance.name} loader={item.instance.loader} iconPath={item.instance.iconPath} />
                  </Show>
                  <span>
                    <em class="home-sr">{item.title}</em>
                    <strong aria-hidden="true">{item.instance.name}</strong>
                    <small><span aria-hidden="true" class="dusk-activity__verb" data-tone={item.crashed ? "error" : undefined}>{item.verb}</span><span aria-hidden="true"> · </span>{item.detail}</small>
                  </span>
                </button>
              </li>
            )}
          </For>
        </Show>
        <For each={blanks()}>
          {(i) => (
            <li class="dusk-activity__blank" aria-hidden={props.loading || items().length > 0 || i > 0 ? "true" : undefined}>
              <i />
              <Show when={!props.loading && items().length === 0 && i === 0} fallback={<span><b /><b /></span>}>
                <span><strong>还没有游戏记录</strong><small>启动游戏后会显示在这里</small></span>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
