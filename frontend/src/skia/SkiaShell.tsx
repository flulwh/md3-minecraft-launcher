import { onCleanup, onMount, type JSX } from "solid-js";
import type { CanvasKit, Paint, Surface } from "canvaskit-wasm";
import canvaskitWasmUrl from "canvaskit-wasm/bin/canvaskit.wasm?url";
import { applyShellLayoutVars, computeShellLayout } from "./layout";

let kitPromise: Promise<CanvasKit> | null = null;

async function loadKit(): Promise<CanvasKit> {
  if (!kitPromise) {
    kitPromise = import("canvaskit-wasm").then(({ default: CanvasKitInit }) =>
      CanvasKitInit({
        locateFile: (file) => (file.endsWith(".wasm") ? canvaskitWasmUrl : file),
      }),
    );
  }
  return kitPromise;
}

function themeColors(): { page: number[]; surface: number[]; line: number[]; accent: number[] } {
  const dark = document.documentElement.dataset.theme === "dark";
  const high = document.documentElement.dataset.contrast === "high";
  if (dark) {
    return {
      page: [18, 28, 24, 1],
      surface: [28, 40, 35, 1],
      line: high ? [220, 230, 224, 1] : [70, 92, 82, 1],
      accent: [122, 168, 112, 1],
    };
  }
  return {
    page: [231, 243, 238, 1],
    surface: [247, 251, 249, 1],
    line: high ? [20, 32, 28, 1] : [186, 206, 196, 1],
    accent: [77, 121, 69, 1],
  };
}

function scheduleIdle(task: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(() => task(), { timeout: 900 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(task, 160);
  return () => window.clearTimeout(id);
}

export function SkiaShell(): JSX.Element {
  let canvas: HTMLCanvasElement | undefined;
  let host: HTMLDivElement | undefined;

  onMount(() => {
    const node = canvas;
    const shell = host?.parentElement;
    if (!node || !shell) return;
    let disposed = false;
    let kit: CanvasKit | null = null;
    let surface: Surface | null = null;
    let fill: Paint | null = null;
    let stroke: Paint | null = null;
    let frame = 0;
    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 0;

    const ensureSurface = (width: number, height: number, dpr: number): Surface | null => {
      if (!kit || !canvas) return null;
      if (surface && lastWidth === width && lastHeight === height && lastDpr === dpr) return surface;
      surface?.delete();
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      surface = kit.MakeCanvasSurface(canvas);
      lastWidth = width;
      lastHeight = height;
      lastDpr = dpr;
      return surface;
    };

    const paint = (): void => {
      frame = 0;
      if (!kit || disposed || !canvas) return;
      const rect = shell.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const dock = shell.querySelector(".fk-dock");
      const title = shell.querySelector(".tb");
      const layout = computeShellLayout({
        width,
        height,
        titleHeight: title instanceof HTMLElement ? title.getBoundingClientRect().height : 56,
        dockHeight: dock instanceof HTMLElement ? dock.getBoundingClientRect().height : 104,
      });
      applyShellLayoutVars(shell, layout);
      const nextSurface = ensureSurface(width, height, dpr);
      if (!nextSurface || !fill || !stroke) return;
      const sk = nextSurface.getCanvas();
      sk.save();
      sk.scale(dpr, dpr);
      const colors = themeColors();

      sk.clear(kit.Color(colors.page[0]!, colors.page[1]!, colors.page[2]!, 1));

      fill.setColor(kit.Color(colors.surface[0]!, colors.surface[1]!, colors.surface[2]!, 0.55));
      sk.drawRRect(
        kit.RRectXY(
          kit.LTRBRect(layout.workspace.x, layout.workspace.y, layout.workspace.x + layout.workspace.w, layout.workspace.y + layout.workspace.h),
          16,
          16,
        ),
        fill,
      );

      fill.setColor(kit.Color(colors.surface[0]!, colors.surface[1]!, colors.surface[2]!, 0.96));
      sk.drawRRect(
        kit.RRectXY(
          kit.LTRBRect(layout.dock.x, layout.dock.y, layout.dock.x + layout.dock.w, layout.dock.y + layout.dock.h),
          18,
          18,
        ),
        fill,
      );
      stroke.setColor(kit.Color(colors.accent[0]!, colors.accent[1]!, colors.accent[2]!, 0.35));
      sk.drawRRect(
        kit.RRectXY(
          kit.LTRBRect(layout.dock.x, layout.dock.y, layout.dock.x + layout.dock.w, layout.dock.y + layout.dock.h),
          18,
          18,
        ),
        stroke,
      );

      fill.setColor(kit.Color(colors.accent[0]!, colors.accent[1]!, colors.accent[2]!, 1));
      sk.drawRect(kit.LTRBRect(0, layout.title.h - 2, 48, layout.title.h), fill);

      sk.restore();
      nextSurface.flush();
      shell.dataset.skia = "ready";
    };

    const requestPaint = (): void => {
      if (disposed || frame) return;
      frame = window.requestAnimationFrame(paint);
    };

    const observer = new ResizeObserver(() => requestPaint());
    observer.observe(shell);
    const themeObserver = new MutationObserver(() => requestPaint());
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-contrast"] });

    const cancelIdle = scheduleIdle(() => {
      void loadKit()
        .then((loaded) => {
          if (disposed) return;
          kit = loaded;
          fill = new kit.Paint();
          fill.setAntiAlias(true);
          fill.setStyle(kit.PaintStyle.Fill);
          stroke = new kit.Paint();
          stroke.setAntiAlias(true);
          stroke.setStyle(kit.PaintStyle.Stroke);
          stroke.setStrokeWidth(1);
          requestPaint();
        })
        .catch(() => {
          shell.dataset.skia = "fallback";
        });
    });

    onCleanup(() => {
      disposed = true;
      cancelIdle();
      if (frame) window.cancelAnimationFrame(frame);
      observer.disconnect();
      themeObserver.disconnect();
      fill?.delete();
      stroke?.delete();
      surface?.delete();
    });
  });

  return (
    <div class="skia-shell" ref={(el) => { host = el; }} aria-hidden="true">
      <canvas ref={(el) => { canvas = el; }} />
    </div>
  );
}
