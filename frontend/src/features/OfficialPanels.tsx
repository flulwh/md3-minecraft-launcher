import { For, Show, createMemo, createSignal, onMount, type JSX } from "solid-js";
import { toolkitApi, type ToolkitOverview } from "../api/toolkitApi";
import { fmtBytes, fmtSpeed } from "../lib/format";

const PANEL_IDS = new Set(["N053", "N054", "N055", "N056", "N057", "N156"]);

export function isOfficialPanelFeature(id: string): boolean {
  return PANEL_IDS.has(id);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? value as Record<string, unknown> : null;
}

export function HomeStatsPanel(): JSX.Element {
  const [overview, setOverview] = createSignal<ToolkitOverview | null>(null);
  const [days, setDays] = createSignal<Array<{ date: string; seconds: number }>>([]);

  onMount(() => {
    void toolkitApi.overview().then(setOverview).catch(() => undefined);
    void toolkitApi.run("playtimeDaily").then((result) => {
      const data = asRecord(result.data);
      const list = Array.isArray(data?.days) ? data.days : [];
      setDays(list.filter((item): item is { date: string; seconds: number } => {
        const row = asRecord(item);
        return typeof row?.date === "string" && typeof row?.seconds === "number";
      }));
    }).catch(() => undefined);
  });

  const peak = createMemo(() => Math.max(1, ...days().map((day) => day.seconds)));

  return (
    <section class="board-card official-panel home-stats" aria-labelledby="home-stats-title">
      <header class="board-card__head">
        <div>
          <h2 id="home-stats-title">启动总览</h2>
          <p>实例、时长和近 30 日游玩</p>
        </div>
      </header>
      <div class="official-stats">
        <article>
          <small>实例</small>
          <strong>{overview()?.instanceCount ?? "--"}</strong>
        </article>
        <article>
          <small>游玩时长</small>
          <strong>{overview() ? `${Math.round((overview()!.playtimeSeconds || 0) / 60)} 分钟` : "--"}</strong>
        </article>
        <article>
          <small>进行中</small>
          <strong>{overview()?.liveSessions ?? "--"}</strong>
        </article>
        <article>
          <small>收藏</small>
          <strong>{overview()?.favoriteCount ?? "--"}</strong>
        </article>
      </div>
      <div class="playtime-chart" role="img" aria-label="近 30 日游玩时长">
        <For each={days()} fallback={<p class="official-panel__empty">还没有游玩记录。</p>}>
          {(day) => (
            <span
              class="playtime-chart__bar"
              title={`${day.date} · ${Math.round(day.seconds / 60)} 分钟`}
              style={{ height: `${Math.max(8, Math.round((day.seconds / peak()) * 56))}px` }}
            />
          )}
        </For>
      </div>
    </section>
  );
}

export function InstanceHealthPanel(): JSX.Element {
  const [health, setHealth] = createSignal<{ healthy: number; issues: number; notInstalled: number } | null>(null);

  onMount(() => {
    void toolkitApi.run("healthDistribution").then((result) => {
      const data = asRecord(result.data);
      if (!data) return;
      setHealth({
        healthy: Number(data.healthy ?? 0),
        issues: Number(data.issues ?? 0),
        notInstalled: Number(data.notInstalled ?? 0),
      });
    }).catch(() => undefined);
  });

  return (
    <section class="official-panel page-stats" aria-labelledby="instance-health-title">
      <header class="official-panel__head">
        <h2 id="instance-health-title">实例健康</h2>
        <p>健康、异常和未安装的数量</p>
      </header>
      <div class="official-stats">
        <article>
          <small>健康</small>
          <strong>{health()?.healthy ?? "--"}</strong>
        </article>
        <article>
          <small>异常</small>
          <strong>{health()?.issues ?? "--"}</strong>
        </article>
        <article>
          <small>未安装</small>
          <strong>{health()?.notInstalled ?? "--"}</strong>
        </article>
      </div>
    </section>
  );
}

export function DownloadTrendPanel(): JSX.Element {
  const [speed, setSpeed] = createSignal<number | null>(null);
  const [limit, setLimit] = createSignal<number | null>(null);
  const [byStatus, setByStatus] = createSignal<Array<{ key: string; bytes: number }>>([]);

  onMount(() => {
    void toolkitApi.run("downloadTrend").then((result) => {
      const data = asRecord(result.data);
      if (!data) return;
      setSpeed(typeof data.speedBps === "number" ? data.speedBps : 0);
      setLimit(typeof data.limitBps === "number" ? data.limitBps : 0);
      const buckets = asRecord(data.byStatus) ?? {};
      setByStatus(Object.entries(buckets).map(([key, bytes]) => ({ key, bytes: Number(bytes) || 0 })));
    }).catch(() => undefined);
  });

  return (
    <section class="official-panel page-stats" aria-labelledby="download-trend-title">
      <header class="official-panel__head">
        <h2 id="download-trend-title">下载吞吐</h2>
        <p>当前速度、限速和各状态体积</p>
      </header>
      <div class="official-stats">
        <article>
          <small>当前速度</small>
          <strong>{speed() === null ? "--" : fmtSpeed(speed())}</strong>
        </article>
        <article>
          <small>限速</small>
          <strong>{limit() === null ? "--" : limit() === 0 ? "不限速" : fmtSpeed(limit())}</strong>
        </article>
        <For each={byStatus()}>
          {(item) => (
            <article>
              <small>{item.key}</small>
              <strong>{fmtBytes(item.bytes)}</strong>
            </article>
          )}
        </For>
      </div>
    </section>
  );
}

export function DiskUsagePanel(): JSX.Element {
  const [usage, setUsage] = createSignal<{ data: number; instances: number; cache: number } | null>(null);

  onMount(() => {
    void toolkitApi.run("diskUsage").then((result) => {
      const data = asRecord(result.data);
      if (!data) return;
      const read = (key: string): number => {
        const part = asRecord(data[key]);
        return typeof part?.bytes === "number" ? part.bytes : 0;
      };
      setUsage({ data: read("data"), instances: read("instances"), cache: read("cache") });
    }).catch(() => undefined);
  });

  return (
    <section class="official-panel page-stats" aria-labelledby="disk-usage-title">
      <header class="official-panel__head">
        <h2 id="disk-usage-title">磁盘占用</h2>
        <p>数据目录、实例和缓存</p>
      </header>
      <div class="official-stats">
        <article>
          <small>数据目录</small>
          <strong>{usage() ? fmtBytes(usage()!.data) : "--"}</strong>
        </article>
        <article>
          <small>实例</small>
          <strong>{usage() ? fmtBytes(usage()!.instances) : "--"}</strong>
        </article>
        <article>
          <small>缓存</small>
          <strong>{usage() ? fmtBytes(usage()!.cache) : "--"}</strong>
        </article>
      </div>
    </section>
  );
}
