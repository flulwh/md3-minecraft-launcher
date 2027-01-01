/**
 * Heap size recommendation for a Minecraft instance.
 *
 * Heuristic, deliberately conservative: the JVM should never be given nearly
 * all of physical RAM (the OS, GPU driver and native libraries need headroom).
 */
import os from "node:os";

export interface MemoryRecommendationInput {
  /** Total physical RAM in MiB. */
  totalMemMb: number;
  /** Free/available physical RAM in MiB (optional). */
  freeMemMb?: number;
  /** Minecraft version string, e.g. "1.20.1". */
  minecraftVersion: string;
  /** Loader id (vanilla/fabric/forge/neoforge/quilt). */
  loader: string;
  /** Number of mods installed in the instance. */
  modCount?: number;
}

export interface MemoryRecommendation {
  recommendedMb: number;
  minMb: number;
  maxMb: number;
  totalMemMb: number;
  /** Short human-readable reason for the recommendation. */
  reason: string;
}

const ROUND_STEP_MB = 256;

/** Detect major.minor of a Minecraft version like "1.20.1" or "1.20". */
export function minecraftMinor(version: string): number {
  const m = /^1\.(\d+)/.exec(version.trim());
  return m ? Number(m[1]) : 0;
}

/** Heap headroom target: how much physical RAM the JVM may use at most. */
export function heapCapMb(totalMemMb: number): number {
  if (totalMemMb <= 4096) return Math.max(512, Math.floor(totalMemMb * 0.5));
  if (totalMemMb <= 8192) return Math.floor(totalMemMb * 0.6);
  if (totalMemMb <= 16384) return Math.floor(totalMemMb * 0.65);
  return Math.min(12288, Math.floor(totalMemMb * 0.7));
}

function roundToStep(value: number): number {
  return Math.max(512, Math.round(value / ROUND_STEP_MB) * ROUND_STEP_MB);
}

export function recommendMemory(input: MemoryRecommendationInput): MemoryRecommendation {
  const totalMemMb = Math.max(1024, Math.floor(input.totalMemMb));
  const cap = Math.min(16384, heapCapMb(totalMemMb));
  const minor = minecraftMinor(input.minecraftVersion);
  const loader = input.loader.toLowerCase();
  const mods = Math.max(0, Math.floor(input.modCount ?? 0));

  // Base vanilla footprint grows with newer versions.
  let base = minor >= 17 ? 2048 : minor >= 12 ? 1536 : 1024;
  let reason = `Minecraft ${input.minecraftVersion} 原版基础推荐`;

  if (loader !== "vanilla" && loader !== "") {
    if (loader === "forge" || loader === "neoforge") {
      base += 1024;
      reason = `${loader} 加载器额外需要约 1 GB`;
    } else if (loader === "fabric" || loader === "quilt") {
      base += 512;
      reason = `${loader} 加载器额外需要约 0.5 GB`;
    }
  }

  if (mods > 0) {
    // Roughly 16 MB per mod, capped so a huge pack does not demand absurd RAM.
    const modExtra = Math.min(4096, mods * 16);
    base += modExtra;
    reason = `已安装 ${mods} 个模组，额外预留约 ${Math.round(modExtra / 256) * 256} MB`;
  }

  let recommendedMb = roundToStep(Math.min(cap, base));
  // PCL2-style auto allocation also watches currently free RAM so a busy
  // machine does not hand the JVM more heap than the OS can spare.
  if (input.freeMemMb !== undefined && Number.isFinite(input.freeMemMb)) {
    const freeCap = roundToStep(Math.max(512, Math.floor(input.freeMemMb) - 1024));
    if (freeCap < recommendedMb) {
      recommendedMb = Math.max(512, freeCap);
      reason = `${reason}；当前可用内存约 ${Math.floor(input.freeMemMb)} MB，已下调推荐值`;
    }
  }
  // Minimum is a sane floor, never above the recommendation.
  const minMb = Math.min(recommendedMb, 1024);

  return {
    recommendedMb,
    minMb,
    maxMb: Math.max(recommendedMb, cap),
    totalMemMb,
    reason,
  };
}

/** System-level convenience wrapper used by routes. */
export function recommendMemoryFromSystem(
  input: Omit<MemoryRecommendationInput, "totalMemMb" | "freeMemMb">,
): MemoryRecommendation {
  return recommendMemory({
    ...input,
    totalMemMb: Math.floor(os.totalmem() / 1024 / 1024),
    freeMemMb: Math.floor(os.freemem() / 1024 / 1024),
  });
}
