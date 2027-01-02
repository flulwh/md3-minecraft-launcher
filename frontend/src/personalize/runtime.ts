import { createEffect, createRoot, createSignal } from "solid-js";
import { launchStore } from "../stores/launchStore";
import { CONFIG_KEY, PROFILES_KEY, config, reloadFromStorage } from "./store";
import { applyTheme, type Mode } from "./theme";

const [mode, setMode] = createSignal<Mode>("light");
const [reducedMotion, setReducedMotion] = createSignal(false);
const [hidden, setHidden] = createSignal(false);
const [gameRunning, setGameRunning] = createSignal(false);
export { mode, reducedMotion, hidden, gameRunning };

export const effectsPaused = (): boolean =>
  hidden() || reducedMotion() || config().perf === "lite" || (config().pauseInGame && gameRunning());

let started = false;

export function startRuntime(): void {
  if (started || typeof document === "undefined") return;
  started = true;
  const root = document.documentElement;
  const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const schemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
  const [env, setEnv] = createSignal({ legacyAccent: "", highContrast: false });

  const sync = () => {
    const { theme, motion, accent, contrast } = root.dataset;
    setMode(theme === "dark" || theme === "light" ? theme : schemeQuery?.matches ? "dark" : "light");
    setReducedMotion(motion === "reduced" || motion === "off" || !!motionQuery?.matches);
    const next = { legacyAccent: accent ?? "", highContrast: contrast === "high" };
    const prev = env();
    if (prev.legacyAccent !== next.legacyAccent || prev.highContrast !== next.highContrast) setEnv(next);
  };
  const syncHidden = () => setHidden(document.visibilityState === "hidden");
  const syncGame = () => setGameRunning(
    Object.values(launchStore.getState().byInstance).some((s) => s.phase === "running" || s.phase === "launching" || s.phase === "stopping"),
  );
  sync(); syncHidden(); syncGame();

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-motion", "data-accent", "data-contrast"] });
  motionQuery?.addEventListener?.("change", sync);
  schemeQuery?.addEventListener?.("change", sync);
  document.addEventListener("visibilitychange", syncHidden);
  launchStore.subscribe(syncGame);
  window.addEventListener("storage", (e) => { if (e.key === CONFIG_KEY || e.key === PROFILES_KEY) reloadFromStorage(); });

  const apply = () => applyTheme(root, config(), { ...env(), mode: mode(), reducedMotion: reducedMotion() });
  apply();
  createRoot(() => createEffect(apply));
}
