import { uiStore } from "../stores/uiStore";
import { DEFAULT_ACCENT, workspaceStore } from "../stores/workspaceStore";

const MIGRATION_KEY = "flu-dusk-defaults-v1";
const WHITE_GLASS_KEY = "flu-white-glass-v1";
const ACCENT_KEY = "flu-azure-default-v1";

/**
 * Older builds persisted the previous defaults on every store write. Move
 * those values to the current defaults (light theme with white glass and a
 * blue accent) once; any choice made afterwards is kept. The resolved values
 * are written to <html> so the personalization runtime starts in the right mode.
 */
export function migrateThemeDefaults(): void {
  try {
    const workspace = workspaceStore.getState();
    if (!localStorage.getItem(ACCENT_KEY)) {
      const previousDefault = localStorage.getItem(MIGRATION_KEY) ? "violet" : "sage";
      if (workspace.accent === previousDefault) workspace.setAccent(DEFAULT_ACCENT);
      localStorage.setItem(ACCENT_KEY, "1");
      localStorage.setItem(MIGRATION_KEY, "1");
    }
    if (!localStorage.getItem(WHITE_GLASS_KEY)) {
      if (uiStore.getState().mode === "dark") uiStore.getState().setMode("light");
      localStorage.setItem(WHITE_GLASS_KEY, "1");
    }
  } catch {
    // Storage is unavailable; the in-memory defaults already apply.
  }
  const { mode } = uiStore.getState();
  const { accent, contrast } = workspaceStore.getState();
  const root = document.documentElement;
  root.dataset.theme = mode === "system" ? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light") : mode;
  root.dataset.accent = accent;
  root.dataset.contrast = contrast;
}

/** Tells the desktop shell which background to paint before the next load. */
export function syncWindowTheme(): void {
  const send = window.launcher?.setTheme;
  if (!send) return;
  let last: string | undefined;
  const sync = (): void => {
    const { mode } = uiStore.getState();
    if (mode === last) return;
    last = mode;
    document.documentElement.dataset.boot = mode === "dark" || (mode === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
    void send(mode).catch(() => undefined);
  };
  sync();
  uiStore.subscribe(sync);
}
