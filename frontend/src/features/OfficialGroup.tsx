import { For, Show, createSignal, onCleanup, type JSX } from "solid-js";
import { motionAllows } from "../fluid/prefs";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { FEATURES } from "./catalog";
import { runFeature } from "./runFeature";
import { toast } from "../stores/toastStore";
import { OFFICIAL_GROUPS, type OfficialGroupDef } from "./officialGroups";

export function OfficialGroup(props: { group: OfficialGroupDef; staggerStart?: number; staggerCount?: number }): JSX.Element {
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal<string | null>(null);
  const [result, setResult] = createSignal("");
  const features = () => props.group.ids
    .map((id) => FEATURES.find((feature) => feature.id === id))
    .filter((feature): feature is NonNullable<typeof feature> => Boolean(feature));

  const execute = async (id: string): Promise<void> => {
    const feature = FEATURES.find((item) => item.id === id);
    if (!feature) return;
    setBusy(id);
    try {
      const outcome = await runFeature(feature, (to) => navigate(to));
      const detail = outcome.detail && outcome.detail.length > 160 ? `${outcome.detail.slice(0, 160)}…` : outcome.detail;
      setResult(detail ? `${outcome.message} · ${detail}` : outcome.message);
      toast.success(outcome.message);
    } catch (err) {
      const message = err instanceof Error ? err.message : "执行失败";
      setResult(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section class="official-group" aria-labelledby={`official-${props.group.id}`}>
      <header class="official-group__head">
        <h3 id={`official-${props.group.id}`}>{props.group.title}</h3>
        <p>{props.group.hint}</p>
      </header>
      <div class="official-group__chips">
        <For each={features()}>
          {(feature, index) => (
            <button
              type="button"
              class="official-chip"
              title={feature.summary}
              disabled={busy() !== null}
              style={{
                "--stagger": String((props.staggerStart ?? 0) + index()),
                "--stagger-count": String(props.staggerCount ?? features().length),
              }}
              onClick={() => void execute(feature.id)}
            >
              {feature.name}
            </button>
          )}
        </For>
      </div>
      <Show when={result()}>
        <p class="official-group__result" role="status">{result()}</p>
      </Show>
    </section>
  );
}

export function OfficialPageGroups(props: { page: string }): JSX.Element {
  const groups = () => OFFICIAL_GROUPS[props.page] ?? [];
  const placed = () => {
    let start = 0;
    return groups().map((group) => {
      const item = { group, start };
      start += group.ids.length;
      return item;
    });
  };
  const count = () => placed().reduce((sum, item) => sum + item.group.ids.length, 0);
  return (
    <div class="official-groups" data-page={props.page}>
      <For each={placed()}>{(item) => <OfficialGroup group={item.group} staggerStart={item.start} staggerCount={count()} />}</For>
    </div>
  );
}

type FoldPhase = "closed" | "open" | "closing";

function closeDuration(count: number): number {
  return 200 + Math.max(0, count - 1) * 12 + 40;
}

export function OfficialMore(props: { page: string; label: string }): JSX.Element {
  const [phase, setPhase] = createSignal<FoldPhase>("closed");
  const count = () => (OFFICIAL_GROUPS[props.page] ?? []).reduce((sum, group) => sum + group.ids.length, 0);
  let closeTimer: number | null = null;

  const clearClose = (): void => {
    if (closeTimer !== null) window.clearTimeout(closeTimer);
    closeTimer = null;
  };

  const toggle = (): void => {
    clearClose();
    if (phase() === "open") {
      if (!motionAllows()) {
        setPhase("closed");
        return;
      }
      setPhase("closing");
      closeTimer = window.setTimeout(() => {
        setPhase("closed");
        closeTimer = null;
      }, closeDuration(count()));
      return;
    }
    setPhase("open");
  };

  onCleanup(clearClose);

  return (
    <section
      class="official-more"
      data-phase={phase()}
      data-open={phase() === "closed" ? undefined : ""}
      data-page={props.page}
    >
      <button
        type="button"
        class="official-more__toggle"
        aria-expanded={phase() === "open"}
        onClick={toggle}
      >
        <span>
          <strong>{props.label}</strong>
          <small>{count()} 项，需要时再展开</small>
        </span>
        <AppIcon name="expand_more" size={18} />
      </button>
      <div class="official-more__fold" aria-hidden={phase() === "closed"} inert={phase() === "closed" ? true : undefined}>
        <div class="official-more__fold-inner">
          <OfficialPageGroups page={props.page} />
        </div>
      </div>
    </section>
  );
}

export function DockQuickActions(): JSX.Element {
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal(false);
  const [more, setMore] = createSignal<FoldPhase>("closed");
  let closeTimer: number | null = null;
  onCleanup(() => {
    if (closeTimer !== null) window.clearTimeout(closeTimer);
  });
  const primary = [
    { id: "N009", label: "进入世界" },
    { id: "N010", label: "进入服务器" },
  ];
  const extra = [
    { id: "N012", label: "修复" },
    { id: "N014", label: "固定实例" },
    { id: "N075", label: "全部停止" },
  ];

  const run = async (id: string): Promise<void> => {
    const feature = FEATURES.find((item) => item.id === id);
    if (!feature) return;
    setBusy(true);
    try {
      const outcome = await runFeature(feature, (to) => navigate(to));
      toast.success(outcome.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "执行失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="fk-dock__quick" role="group" aria-label="启动快捷操作">
      <For each={primary}>
        {(action) => (
          <button type="button" class="fk-dock__quick-btn" disabled={busy()} onClick={() => void run(action.id)}>
            {action.label}
          </button>
        )}
      </For>
      <button
        type="button"
        class="fk-dock__quick-btn"
        aria-expanded={more() === "open"}
        onClick={() => {
          if (closeTimer !== null) window.clearTimeout(closeTimer);
          if (more() === "open") {
            if (!motionAllows()) {
              setMore("closed");
              return;
            }
            setMore("closing");
            closeTimer = window.setTimeout(() => {
              setMore("closed");
              closeTimer = null;
            }, closeDuration(extra.length));
            return;
          }
          setMore("open");
        }}
      >
        {more() === "closed" ? "更多" : "收起"}
      </button>
      <div class="fk-dock__fold" data-phase={more()} aria-hidden={more() === "closed"} inert={more() === "closed" ? true : undefined}>
        <div class="fk-dock__fold-inner">
          <For each={extra}>
            {(action, index) => (
              <button
                type="button"
                class="fk-dock__quick-btn"
                disabled={busy()}
                style={{ "--stagger": String(index()), "--stagger-count": String(extra.length) }}
                onClick={() => void run(action.id)}
              >
                {action.label}
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
