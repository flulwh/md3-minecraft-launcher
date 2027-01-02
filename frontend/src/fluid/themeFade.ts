import { motionAllows } from "./prefs";

/** Cross-fades the whole window when the color theme changes. */
export function withThemeFade(apply: () => void): void {
  if (!motionAllows() || typeof document.startViewTransition !== "function") {
    apply();
    return;
  }
  // A newer transition skips this one; that rejection is expected.
  document.startViewTransition(apply).ready?.catch(() => undefined);
}
