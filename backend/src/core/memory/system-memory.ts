/**
 * Machine memory snapshot and slider bounds used by the launcher UI and
 * auto-allocation. Heap recommendations stay conservative; the slider may go
 * higher so a user on a large machine can still assign 10 GB+.
 */
import os from "node:os";
import { heapCapMb, recommendMemory, type MemoryRecommendation } from "./memory-recommendation.js";

export interface SystemMemorySnapshot {
  totalMemMb: number;
  freeMemMb: number;
  usedMemMb: number;
  heapCapMb: number;
  sliderMaxMb: number;
  recommendedMb: number;
  reason: string;
}

const ROUND_STEP_MB = 256;

function roundDownToStep(value: number): number {
  return Math.max(1024, Math.floor(value / ROUND_STEP_MB) * ROUND_STEP_MB);
}

/** Leave about a quarter of physical RAM for the OS, GPU and native libraries. */
export function sliderMaxMb(totalMemMb: number): number {
  const total = Math.max(2048, Math.floor(totalMemMb));
  return Math.min(65536, roundDownToStep(total * 0.75));
}

export function readSystemMemory(): SystemMemorySnapshot {
  const totalMemMb = Math.floor(os.totalmem() / 1024 / 1024);
  const freeMemMb = Math.floor(os.freemem() / 1024 / 1024);
  const recommendation: MemoryRecommendation = recommendMemory({
    totalMemMb,
    freeMemMb,
    minecraftVersion: "1.21",
    loader: "vanilla",
  });
  return {
    totalMemMb,
    freeMemMb,
    usedMemMb: Math.max(0, totalMemMb - freeMemMb),
    heapCapMb: heapCapMb(totalMemMb),
    sliderMaxMb: sliderMaxMb(totalMemMb),
    recommendedMb: recommendation.recommendedMb,
    reason: recommendation.reason,
  };
}
