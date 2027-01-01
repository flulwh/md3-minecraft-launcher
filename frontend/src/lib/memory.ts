/** Slider / label helpers for Java heap allocation. */

export const MEMORY_SLIDER_FALLBACK_MAX_MB = 16384;

export function formatMemoryMb(value: number): string {
  const gb = value / 1024;
  return `${value} MB · ${gb.toFixed(value % 1024 === 0 ? 0 : 1)} GB`;
}

export function sliderMaxMb(totalMemMb?: number, currentMb?: number): number {
  const fromMachine = totalMemMb && totalMemMb > 0
    ? Math.min(65536, Math.max(2048, Math.floor((totalMemMb * 0.75) / 256) * 256))
    : MEMORY_SLIDER_FALLBACK_MAX_MB;
  return Math.max(fromMachine, currentMb ?? 0);
}

export function sliderMarks(maxMb: number): number[] {
  const candidates = maxMb >= 16384 ? [4096, 8192, 12288, 16384] : maxMb >= 10240 ? [2048, 6144, 10240] : [2048, 4096, 8192];
  return candidates.filter((value) => value <= maxMb);
}
