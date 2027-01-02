/** Shared download speed cap. 0 means unlimited. */
let limitBps = 0;
let tokens = 0;
let lastRefill = Date.now();

export function setDownloadSpeedLimitBps(bps: number): void {
  limitBps = Number.isFinite(bps) ? Math.max(0, Math.floor(bps)) : 0;
  tokens = limitBps;
  lastRefill = Date.now();
}

export function getDownloadSpeedLimitBps(): number {
  return limitBps;
}

export async function throttleDownloadBytes(byteCount: number): Promise<void> {
  if (limitBps <= 0 || byteCount <= 0) return;
  const now = Date.now();
  const elapsed = Math.max(0, now - lastRefill);
  tokens = Math.min(limitBps, tokens + (limitBps * elapsed) / 1000);
  lastRefill = now;
  tokens -= byteCount;
  if (tokens >= 0) return;
  const waitMs = Math.ceil((-tokens / limitBps) * 1000);
  await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 2000)));
  tokens = 0;
  lastRefill = Date.now();
}
