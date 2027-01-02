import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { FEATURES } from "./catalog";
import { runFeature } from "./runFeature";
import { toast } from "../stores/toastStore";
import { OFFICIAL_GROUPS, type OfficialGroupDef } from "./officialGroups";

export { runFeature };

const FEATURE_BY_ID = new Map(FEATURES.map((feature) => [feature.id, feature]));
export const findFeature = (id: string) => FEATURE_BY_ID.get(id);

export function OfficialGroup(props: { group: OfficialGroupDef; staggerStart?: number; staggerCount?: number }): JSX.Element {
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal<string | null>(null);
  const [result, setResult] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  const features = createMemo(() => props.group.ids
    .map((id) => findFeature(id))
    .filter((feature): feature is NonNullable<typeof feature> => Boolean(feature)));

  const execute = async (id: string): Promise<void> => {
    const feature = findFeature(id);
    if (!feature) return;
    setBusy(id);
    try {
      const outcome = await runFeature(feature, (to) => navigate(to));
      if (outcome.cancelled) return;
      const detail = outcome.detail && outcome.detail.length > 160 ? `${outcome.detail.slice(0, 160)}…` : outcome.detail;
      setFailed(false);
      setResult(detail ? `${outcome.message} · ${detail}` : outcome.message);
      toast.success(outcome.message);
    } catch (err) {
      const message = err instanceof Error ? err.message : "执行失败";
      setFailed(true);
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
              aria-busy={busy() === feature.id || undefined}
              style={{
                "--stagger": String((props.staggerStart ?? 0) + index()),
                "--stagger-count": String(props.staggerCount ?? features().length),
              }}
              onClick={() => void execute(feature.id)}
            >
              <span>{feature.name}</span>
            </button>
          )}
        </For>
      </div>
      <Show when={result()}>
        <p class="official-group__result" role="status" data-tone={failed() ? "error" : undefined}>{result()}</p>
      </Show>
    </section>
  );
}

export function OfficialPageGroups(props: { page: string }): JSX.Element {
  const groups = () => OFFICIAL_GROUPS[props.page] ?? [];
  const placed = createMemo(() => {
    let start = 0;
    return groups().map((group) => {
      const item = { group, start };
      start += group.ids.length;
      return item;
    });
  });
  const count = () => placed().reduce((sum, item) => sum + item.group.ids.length, 0);
  return (
    <div class="official-groups" data-page={props.page}>
      <For each={placed()}>{(item) => <OfficialGroup group={item.group} staggerStart={item.start} staggerCount={count()} />}</For>
    </div>
  );
}
