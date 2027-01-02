const CHECK = "M18 62L32 48L50 66L88 28L102 42L50 94Z";

/** Loading indicator; the pulse is a CSS transform/opacity animation. */
export function MorphLoader(props: { done?: boolean; label?: string }) {
  return (
    <span class="morph-loader" role="status" aria-label={props.label ?? "正在载入"} data-done={props.done ? "" : undefined}>
      <span class="morph-loader__stage" aria-hidden="true">
        <svg viewBox="-6 -6 132 132">
          {props.done
            ? <path d={CHECK} fill="currentColor" />
            : <rect x="14" y="14" width="92" height="92" rx="26" fill="currentColor" />}
        </svg>
      </span>
      <span class="morph-loader__label">{props.label ?? "正在载入"}</span>
    </span>
  );
}
