import type { EffectId } from "./schema";

export type CanvasEffect = Exclude<EffectId, "none" | "drift">;
export const isCanvasEffect = (e: EffectId): e is CanvasEffect => e !== "none" && e !== "drift";

const MAX_PARTICLES: Record<CanvasEffect, number> = { petals: 60, stars: 160, snow: 160, fireflies: 60, aurora: 4 };

export function particleCount(effect: CanvasEffect, intensity: number, quality: boolean): number {
  const base = MAX_PARTICLES[effect] * intensity * (quality ? 1 : 0.65);
  return effect === "aurora" ? 2 + Math.round(intensity * 2) : Math.max(4, Math.round(base));
}

interface Particle { x: number; y: number; r: number; v: number; phase: number; tint: number }

export interface EffectOptions { effect: CanvasEffect; intensity: number; speed: number; quality: boolean; dark: boolean; colors: [string, string] }

export interface EffectEngine { setRunning(on: boolean): void; resize(): void; destroy(): void }

export function createEffectEngine(canvas: HTMLCanvasElement, o: EffectOptions): EffectEngine | null {
  let ctx: CanvasRenderingContext2D | null = null;
  try { ctx = canvas.getContext("2d"); } catch { ctx = null; }
  if (!ctx) return null;
  const g = ctx;
  const scale = o.effect === "aurora" ? 0.25 : o.quality ? Math.min(window.devicePixelRatio || 1, 1.5) : 0.75;
  const frameMs = 1000 / (o.quality ? 60 : 30);
  let w = 1, h = 1, time = 0, last = 0, raf = 0, running = false;

  const particles: Particle[] = Array.from({ length: particleCount(o.effect, o.intensity, o.quality) }, () => ({
    x: Math.random(), y: Math.random(), r: 0.4 + Math.random() * 0.8, v: 0.5 + Math.random(), phase: Math.random() * 6.28, tint: Math.random(),
  }));

  const dot = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };

  function draw(dt: number) {
    time += dt * o.speed;
    const step = dt * o.speed;
    g.clearRect(0, 0, w, h);
    g.globalAlpha = 1;
    if (o.effect === "aurora") {
      g.globalCompositeOperation = o.dark ? "lighter" : "source-over";
      particles.forEach((p, i) => {
        const x = w * (0.5 + 0.4 * Math.sin(time * 0.12 * p.v + p.phase));
        const y = h * (0.25 + 0.15 * i + 0.08 * Math.cos(time * 0.17 + p.phase));
        const r = Math.max(w, h) * 0.42;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, o.colors[i % 2]!);
        grad.addColorStop(1, `${o.colors[i % 2]}00`);
        g.globalAlpha = 0.15 + o.intensity * 0.35;
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
      });
      return;
    }
    for (const p of particles) {
      const sway = Math.sin(time * p.v + p.phase);
      switch (o.effect) {
        case "snow":
          p.y += step * 0.06 * p.v; p.x += step * 0.012 * sway;
          g.globalAlpha = 0.5 + p.tint * 0.4; g.fillStyle = "#ffffff";
          dot(p.x * w, p.y * h, p.r * 2.6);
          break;
        case "petals":
          p.y += step * 0.07 * p.v; p.x += step * (0.03 + 0.03 * sway);
          g.globalAlpha = 0.85; g.fillStyle = p.tint > 0.5 ? "#ffb7cf" : "#ffd6e3";
          g.beginPath(); g.ellipse(p.x * w, p.y * h, p.r * 6, p.r * (1.5 + 2.5 * Math.abs(sway)), time * p.v + p.phase, 0, Math.PI * 2); g.fill();
          break;
        case "stars":
          p.x += step * 0.002 * p.v;
          g.globalAlpha = 0.25 + 0.7 * (0.5 + 0.5 * Math.sin(time * 1.6 * p.v + p.phase)); g.fillStyle = p.tint > 0.8 ? o.colors[1] : "#ffffff";
          dot(p.x * w, p.y * h * 0.8, p.r * 1.5);
          break;
        case "fireflies": {
          p.x += step * 0.015 * Math.sin(time * 0.5 * p.v + p.phase);
          p.y += step * 0.012 * Math.cos(time * 0.4 * p.v + p.phase * 2);
          const a = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(time * 1.4 * p.v + p.phase));
          g.fillStyle = "#ffe27a";
          g.globalAlpha = a * 0.18; dot(p.x * w, p.y * h, p.r * 8);
          g.globalAlpha = a; dot(p.x * w, p.y * h, p.r * 2.2);
          break;
        }
      }
      if (p.y > 1.05) p.y = -0.05; else if (p.y < -0.05) p.y = 1.05;
      if (p.x > 1.05) p.x = -0.05; else if (p.x < -0.05) p.x = 1.05;
    }
  }

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const elapsed = now - last;
    if (elapsed < frameMs - 2) return;
    last = now;
    draw(Math.min(elapsed, 100) / 1000);
  }

  function resize() {
    w = Math.max(1, canvas.clientWidth); h = Math.max(1, canvas.clientHeight);
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    g.setTransform(scale, 0, 0, scale, 0, 0);
    draw(0);
  }
  resize();

  const setRunning = (on: boolean) => {
    if (on === running) return;
    running = on;
    if (on) { last = performance.now(); raf = requestAnimationFrame(frame); } else cancelAnimationFrame(raf);
  };
  return { setRunning, resize, destroy: () => setRunning(false) };
}
