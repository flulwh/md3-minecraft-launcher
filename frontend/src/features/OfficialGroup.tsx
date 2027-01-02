import { createSignal, onCleanup, type JSX } from "solid-js";
import { motionAllows, motionDuration } from "../fluid/prefs";
import { AppIcon } from "../design-system/AppIcon";
import { warm } from "../lib/deferred";
import { LazyOfficialPageGroups } from "./lazyFeatures";
import { OFFICIAL_GROUPS } from "./officialGroups";

const warmFeatures = (): void => warm(LazyOfficialPageGroups);

type FoldPhase = "closed" | "open" | "closing";

/** Matches the fold collapse in polish/studio.css. */
const CLOSE_DURATION = 240;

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
      }, motionDuration(CLOSE_DURATION));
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
        onPointerEnter={warmFeatures}
        onFocus={warmFeatures}
        onClick={toggle}
      >
        <span>
          <strong>{props.label}</strong>
          <small>{count()} 项，{phase() === "open" ? "点击收起" : "需要时再展开"}</small>
        </span>
        <AppIcon name="expand_more" size={18} />
      </button>
      <div class="official-more__fold" aria-hidden={phase() !== "open"} inert={phase() === "open" ? undefined : true}>
        <div class="official-more__fold-inner">
          <LazyOfficialPageGroups when={phase() !== "closed"} page={props.page} />
        </div>
      </div>
    </section>
  );
}
