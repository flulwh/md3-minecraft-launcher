import { For, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup, type JSX } from "solid-js";
import "./personalize.css";
import { createEffectEngine, isCanvasEffect } from "./effects";
import { loadMedia, mediaList, mediaUrl } from "./media";
import { effectsPaused, mode, reducedMotion, startRuntime } from "./runtime";
import type { PageId } from "./schema";
import { config } from "./store";
import { computeTheme } from "./theme";
import { FALLBACKS, backdropFilter, builtinUrl, dimAlpha, nextSlide, pageForRoute, resolveWallpaper, type ResolvedWallpaper } from "./wallpaper";

const currentRoute = () => window.location.hash || window.location.pathname;

function useRoutePage() {
  const [page, setPage] = createSignal<PageId>(pageForRoute(currentRoute()));
  const sync = () => setPage(pageForRoute(currentRoute()));
  // Solid's router navigates through history.pushState, which fires no event.
  const timer = window.setInterval(sync, 200);
  window.addEventListener("hashchange", sync);
  window.addEventListener("popstate", sync);
  onCleanup(() => {
    window.clearInterval(timer);
    window.removeEventListener("hashchange", sync);
    window.removeEventListener("popstate", sync);
  });
  return page;
}

const missing = new Set<string>();

function Layer(props: { wp: ResolvedWallpaper; paused: boolean }) {
  const wp = props.wp;
  const page = wp.kind === "none" ? "home" : wp.page;
  const [ready, setReady] = createSignal(false);
  const [failed, setFailed] = createSignal(wp.kind === "builtin" && missing.has(wp.page));
  const [custom] = createResource(() => (wp.kind === "custom" ? wp.id : false), async (id) => {
    await loadMedia();
    const meta = mediaList().find((m) => m.id === id);
    const url = meta ? await mediaUrl(id) : null;
    return meta && url ? { url, kind: meta.kind } : null;
  });
  const src = () => (wp.kind === "builtin" ? { url: builtinUrl(wp.page), kind: "image" as const } : custom.loading ? null : custom() ?? null);
  const style = () => ({ "object-fit": config().fit });
  const onError = () => { if (wp.kind === "builtin") missing.add(wp.page); setFailed(true); };

  return (
    <div class="pz-layer" style={{ background: FALLBACKS[page] }}>
      <Show when={!failed() && src()} keyed>
        {(media) => media.kind === "video" ? (
          <video
            class="pz-media" classList={{ "is-ready": ready() }} style={style()} src={media.url}
            muted loop playsinline preload="auto" disablepictureinpicture
            ref={(el) => {
              el.muted = true;
              createEffect(() => {
                if (props.paused) el.pause();
                else void Promise.resolve(el.play()).catch(() => undefined);
              });
              onCleanup(() => { el.pause(); el.removeAttribute("src"); el.load(); });
            }}
            onLoadedData={() => setReady(true)} onError={onError}
          />
        ) : (
          <img class="pz-media" classList={{ "is-ready": ready() }} style={style()} src={media.url} alt="" decoding="async" draggable={false}
            onLoad={() => setReady(true)} onError={onError} />
        )}
      </Show>
    </div>
  );
}

function Effects(props: { paused: boolean; unveiled: boolean }) {
  let canvas!: HTMLCanvasElement;
  const key = createMemo(() => {
    const c = config();
    // The home scene has no light veil, so its effects keep the dark-scene rendering.
    const scene = props.unveiled ? "dark" : mode();
    const { vars } = computeTheme(c, { mode: scene, legacyAccent: document.documentElement.dataset.accent });
    return JSON.stringify([c.effect, c.effectIntensity, c.effectSpeed, c.perf === "quality", scene === "dark", vars["--pz-accent"], vars["--pz-accent-2"]]);
  });
  createEffect(() => {
    const [effect, intensity, speed, quality, dark, a, b] = JSON.parse(key());
    const engine = createEffectEngine(canvas, { effect, intensity, speed, quality, dark, colors: [a, b] });
    if (!engine) return;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => engine.resize());
    observer?.observe(canvas);
    createEffect(() => engine.setRunning(!props.paused));
    onCleanup(() => { observer?.disconnect(); engine.destroy(); });
  });
  return <canvas ref={canvas} class="pz-effects" />;
}

/** Shared scene for the app backdrop and the settings preview. */
export function BackdropScene(props: { page: PageId; paused?: boolean; preview?: boolean }): JSX.Element {
  const [slide, setSlide] = createSignal(0);
  const paused = () => !!props.paused || effectsPaused();
  const interval = createMemo(() => (config().wallpaperMode === "slideshow" && config().slideshow.length > 1 ? config().slideInterval : 0));
  createEffect(() => {
    const seconds = interval();
    if (!seconds || paused()) return;
    const t = window.setInterval(() => setSlide((s) => nextSlide(s, config().slideshow.length, config().slideShuffle)), seconds * 1000);
    onCleanup(() => window.clearInterval(t));
  });

  const wpKey = createMemo(() => JSON.stringify(resolveWallpaper(config(), props.page, slide())));
  const [layers, setLayers] = createSignal<Array<{ key: string; wp: ResolvedWallpaper }>>([]);
  createEffect(on(wpKey, (key) => {
    const wp = JSON.parse(key) as ResolvedWallpaper;
    if (wp.kind === "none") { setLayers([]); return; }
    const animate = !paused() && config().anim !== "off";
    setLayers((prev) => [...(animate ? prev.filter((l) => l.key !== key).slice(-1) : []), { key, wp }]);
    if (animate) {
      const t = window.setTimeout(() => setLayers((prev) => prev.slice(-1)), 900);
      onCleanup(() => window.clearTimeout(t));
    }
  }));

  const lite = () => config().perf === "lite";
  const drift = () => config().effect === "drift" && !lite() && !reducedMotion();
  const showFx = () => isCanvasEffect(config().effect) && !lite() && !reducedMotion();
  const bleed = () => (lite() ? 0 : config().bgBlur * 1.5);

  return (
    <>
      <Show when={config().wallpaperMode !== "none"}>
        <div class="pz-scene" style={{ filter: backdropFilter(config()), inset: `${-bleed()}px` }}>
          <div class="pz-drift" classList={{ "is-on": drift(), "is-paused": paused() }}
            style={{ "--pz-drift-time": `${40 / config().effectSpeed}s`, "--pz-drift-scale": String(1.03 + config().effectIntensity * 0.1) }}>
            <For each={layers()}>{(layer) => <Layer wp={layer.wp} paused={paused()} />}</For>
          </div>
        </div>
        <div class="pz-dim" style={{ opacity: dimAlpha(config()) }} />
        <Show when={config().vignette > 0 && !lite()}><div class="pz-vignette" style={{ opacity: config().vignette }} /></Show>
      </Show>
      <Show when={showFx()}><Effects paused={paused()} unveiled={!props.preview && props.page === "home" && config().wallpaperMode !== "none"} /></Show>
    </>
  );
}

export function Backdrop() {
  startRuntime();
  const page = useRoutePage();
  return (
    <div class="pz-backdrop" aria-hidden="true" data-page={page()}
      style={{ position: "fixed", inset: "0", width: "100vw", height: "100vh", "pointer-events": "none" }}>
      <BackdropScene page={page()} />
    </div>
  );
}
