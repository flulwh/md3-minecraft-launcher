import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { http } from "../api/http";
import { Events, type EventEnvelope } from "../api/types";
import { motionAllows, motionDuration } from "../fluid/prefs";
import { settingsNavVisible } from "../layout/pageActivity";
import { wsClient } from "../ws/wsClient";

interface MachineMemorySnapshot {
  totalMb: number;
  availableMb: number;
  usedMb: number;
  usedPct: number;
}

interface TrimPayload {
  phase?: "start" | "progress" | "done";
  progress?: number;
  label?: string;
  heapBeforeMb?: number;
  heapAfterMb?: number;
  machine?: {
    before: MachineMemorySnapshot;
    after: MachineMemorySnapshot;
    trimmed?: number;
  };
}

function gb(mb: number): string {
  return (mb / 1024).toFixed(1);
}

function machineSummary(machine: NonNullable<TrimPayload["machine"]>): string {
  const before = machine.before;
  const after = machine.after;
  return `可用 ${gb(before.availableMb)} → ${gb(after.availableMb)} GB · 已用 ${Math.round(before.usedPct)}% → ${Math.round(after.usedPct)}%`;
}

type BannerPhase = "hidden" | "in" | "run" | "done" | "out";

const IDLE_MS = 12_000;
const COOLDOWN_MS = 90_000;

export function MemoryCleanBanner() {
  const [phase, setPhase] = createSignal<BannerPhase>("hidden");
  const [progress, setProgress] = createSignal(0);
  const [label, setLabel] = createSignal("正在清理内存");
  const [detail, setDetail] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  let hideTimer: number | null = null;
  let enterTimer: number | null = null;
  let lastRun = 0;
  let lastActive = Date.now();
  let running = false;

  const clearTimers = (): void => {
    if (hideTimer !== null) window.clearTimeout(hideTimer);
    if (enterTimer !== null) window.clearTimeout(enterTimer);
    hideTimer = null;
    enterTimer = null;
  };

  const leave = (): void => {
    clearTimers();
    if (!motionAllows()) {
      setPhase("hidden");
      return;
    }
    setPhase("out");
    hideTimer = window.setTimeout(() => {
      setPhase("hidden");
      hideTimer = null;
    }, motionDuration(200));
  };

  const present = (next: BannerPhase): void => {
    if (phase() === "hidden" || phase() === "out") {
      setPhase("in");
      enterTimer = window.setTimeout(() => {
        enterTimer = null;
        if (phase() === "in") setPhase(next);
      }, motionAllows() ? motionDuration(280) : 0);
      return;
    }
    setPhase(next);
  };

  const showRun = (nextProgress: number, nextLabel: string): void => {
    clearTimers();
    setFailed(false);
    setProgress(Math.max(0, Math.min(100, nextProgress)));
    setLabel(nextLabel);
    if (nextProgress < 100) setDetail("");
    present(nextProgress >= 100 ? "done" : "run");
  };

  const finish = (payload: TrimPayload): void => {
    clearTimers();
    setFailed(false);
    if (payload.machine?.before && payload.machine.after) {
      setDetail(machineSummary(payload.machine));
    } else {
      const before = payload.heapBeforeMb;
      const after = payload.heapAfterMb;
      if (typeof before === "number" && typeof after === "number") {
        const freed = Math.max(0, Math.round((before - after) * 10) / 10);
        setDetail(freed > 0 ? `后端堆释放约 ${freed} MB` : "空闲缓存已释放");
      } else {
        setDetail("空闲缓存已释放");
      }
    }
    setProgress(100);
    setLabel("内存已清理");
    present("done");
    hideTimer = window.setTimeout(() => leave(), 5200);
  };

  const apply = (payload: TrimPayload): void => {
    if (running && payload.phase !== "done") {
      showRun(payload.progress ?? progress(), payload.label ?? label());
      return;
    }
    if (payload.phase === "done") finish(payload);
    else showRun(payload.progress ?? 12, payload.label ?? "正在清理内存");
  };

  const pause = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

  const runTrim = async (): Promise<void> => {
    if (running) return;
    if (Date.now() - lastRun < COOLDOWN_MS) return;
    running = true;
    lastRun = Date.now();
    showRun(8, "正在清理内存");
    try {
      const pending = http.post<TrimPayload>("/api/v1/system/memory/trim", {});
      // The rejection is handled below; this keeps it from surfacing as unhandled meanwhile.
      pending.catch(() => undefined);
      try {
        await window.launcher?.trimMemory?.();
      } catch {
        /* desktop trim is optional in the browser */
      }
      showRun(36, "正在释放缓存");
      await pause(motionAllows() ? 420 : 0);
      showRun(68, "正在释放本机内存");
      await pause(motionAllows() ? 420 : 0);
      const result = await pending;
      finish({ phase: "done", ...result });
    } catch {
      clearTimers();
      setFailed(true);
      setLabel("内存清理未完成");
      setDetail("稍后会再试一次");
      setProgress(100);
      present("done");
      hideTimer = window.setTimeout(() => leave(), 5200);
    } finally {
      running = false;
    }
  };

  onMount(() => {
    const bump = (): void => {
      lastActive = Date.now();
    };
    window.addEventListener("pointerdown", bump, { passive: true });
    window.addEventListener("keydown", bump, { passive: true });
    window.addEventListener("wheel", bump, { passive: true });

    const offWs = wsClient.on((env: EventEnvelope) => {
      if (env.type !== Events.MEMORY_TRIM) return;
      if (running) return;
      apply((env.data ?? {}) as TrimPayload);
    });
    const offDesktop = window.launcher?.onMemoryTrimmed?.(() => {
      if (!running) apply({ phase: "done", progress: 100, label: "内存已清理" });
    });

    let idle: number | undefined;
    const syncIdle = (): void => {
      document.removeEventListener("visibilitychange", syncIdle);
      window.clearInterval(idle);
      idle = undefined;
      if (document.hidden) return;
      idle = window.setInterval(() => {
        if (Date.now() - lastActive < IDLE_MS) return;
        void runTrim();
      }, 2000);
    };
    syncIdle();
    document.addEventListener("visibilitychange", syncIdle);

    onCleanup(() => {
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
      window.removeEventListener("wheel", bump);
      offWs();
      offDesktop?.();
      window.clearInterval(idle);
      clearTimers();
    });
  });

  return (
    <Show when={phase() !== "hidden"}>
      <aside
        class="memory-banner"
        data-phase={phase()}
        data-failed={failed() ? "" : undefined}
        data-beside-nav={settingsNavVisible() ? "" : undefined}
        role="status"
        aria-live="polite"
      >
        <div class="memory-banner__body">
          <strong>{label()}</strong>
          <span title={detail() || undefined}>{detail() || (phase() === "done" ? "可以继续使用" : "正在释放缓存和空闲缓冲")}</span>
          <div class="memory-banner__track" aria-hidden="true" style={{ "--memory-progress": `${progress()}%` }}>
            <i />
          </div>
        </div>
        <em>{failed() ? "" : `${Math.round(progress())}%`}</em>
      </aside>
    </Show>
  );
}
