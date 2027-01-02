import { For, Show, createMemo, createSignal, type JSX } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { featuresFor, SLOT_LABEL, type FeatureSlot } from "./placement";
import { isOfficialPanelFeature } from "./OfficialPanels";
import { runFeature } from "./runFeature";
import { toast } from "../stores/toastStore";

export function FeatureDeck(props: {
  slot: FeatureSlot;
  title?: string;
  hint?: string;
  compact?: boolean;
  preview?: number;
}): JSX.Element {
  const navigate = useNavigate();
  const features = createMemo(() => featuresFor(props.slot).filter((feature) => !isOfficialPanelFeature(feature.id)));
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [result, setResult] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  const preview = () => props.preview ?? (props.compact ? 6 : 8);
  const shown = createMemo(() => (open() ? features() : features().slice(0, preview())));

  const execute = async (id: string): Promise<void> => {
    const feature = features().find((item) => item.id === id);
    if (!feature) return;
    setBusy(id);
    try {
      const outcome = await runFeature(feature, (to) => navigate(to));
      if (outcome.cancelled) return;
      const detail = outcome.detail && outcome.detail.length > 180 ? `${outcome.detail.slice(0, 180)}…` : outcome.detail;
      const text = detail ? `${outcome.message} · ${detail}` : outcome.message;
      setFailed(false);
      setResult(text);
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
    <section
      class="feature-deck"
      data-slot={props.slot}
      data-compact={props.compact ? "" : undefined}
      aria-label={props.title ?? SLOT_LABEL[props.slot]}
    >
      <Show when={!props.compact}>
        <header class="feature-deck__head">
          <div>
            <h2>{props.title ?? SLOT_LABEL[props.slot]}</h2>
            <Show when={props.hint}>
              <p>{props.hint}</p>
            </Show>
          </div>
          <span class="feature-deck__count">{features().length} 项</span>
        </header>
      </Show>
      <div class="feature-deck__grid">
        <For each={shown()}>
          {(feature) => (
            <button
              type="button"
              class="feature-deck__item"
              title={feature.summary}
              disabled={busy() !== null}
              aria-busy={busy() === feature.id || undefined}
              onClick={() => void execute(feature.id)}
            >
              <strong>{feature.name}</strong>
              <Show when={!props.compact}>
                <small>{feature.summary}</small>
              </Show>
            </button>
          )}
        </For>
      </div>
      <Show when={features().length > preview()}>
        <button type="button" class="feature-deck__more" aria-expanded={open()} onClick={() => setOpen(!open())}>
          {open() ? "收起" : `展开其余 ${features().length - preview()} 项`}
        </button>
      </Show>
      <Show when={result()}>
        <p class="feature-deck__result" role="status" data-tone={failed() ? "error" : undefined}>{result()}</p>
      </Show>
    </section>
  );
}
