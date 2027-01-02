import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { http } from "../api/http";
import { Events, type EventEnvelope } from "../api/types";
import { motionAllows } from "../fluid/prefs";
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

function formatGb(mb: number): string {
  return `${(mb / 1024).toFixed(2)} GB`;
}

function machineSummary(machine: NonNullable<TrimPayload["machine"]>): string {
  const before = machine.before;
  const after = machine.after;
  return `整机 ${formatGb(before.totalMb)} · 可用 ${formatGb(before.availableMb)} → ${formatGb(after.availableMb)} · 已用 ${before.usedPct}% → ${after.usedPct}%`;
}

type BannerPhase = "hidden" | "in" | "run" | "done" | "out";

const IDLE_MS = 12_000;
const COOLDOWN_MS = 90_000;

export function MemoryCleanBanner() {
  const [phase, setPhase] = createSignal<BannerPhase>("hidden");
  const [progress, setProgress] = createSignal(0);
  const [label, setLabel] = createSignal("正在清理内存");
  const [detail, setDetail] = createSignal("");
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
    }, 520);
  };

  const present = (next: BannerPhase): void => {
    if (phase() === "hidden" || phase() === "out") {
      setPhase("in");
      enterTimer = window.setTimeout(() => {
        enterTimer = null;
        if (phase() === "in") setPhase(next);
      }, motionAllows() ? 480 : 0);
      return;
    }
    setPhase(next);
  };

  const showRun = (nextProgress: number, nextLabel: string): void => {
    clearTimers();
    setProgress(Math.max(0, Math.min(100, nextProgress)));
    setLabel(nextLabel);
    if (nextProgress < 100) setDetail("");
    present(nextProgress >= 100 ? "done" : "run");
  };

  const finish = (payload: TrimPayload): void => {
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
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    window.addEventListener("wheel", bump, { passive: true });

    const offWs = wsClient.on((env: EventEnvelope) => {
      if (env.type !== Events.MEMORY_TRIM) return;
      if (running) return;
      apply((env.data ?? {}) as TrimPayload);
    });
    const offDesktop = window.launcher?.onMemoryTrimmed?.(() => {
      if (!running) apply({ phase: "done", progress: 100, label: "内存已清理" });
    });

    const idle = window.setInterval(() => {
      if (document.hidden) return;
      if (Date.now() - lastActive < IDLE_MS) return;
      void runTrim();
    }, 2000);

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
        role="status"
        aria-live="polite"
        style={{ "--memory-progress": `${progress()}%` }}
      >
        <span class="memory-banner__ripple" aria-hidden="true" />
        <span class="memory-banner__ripple memory-banner__ripple--late" aria-hidden="true" />
        <span class="memory-banner__spark" aria-hidden="true" />
        <div class="memory-banner__body">
          <strong>{label()}</strong>
          <span>{detail() || (phase() === "done" ? "可以继续使用" : "正在释放缓存和空闲缓冲")}</span>
          <div class="memory-banner__track" aria-hidden="true">
            <i />
          </div>
        </div>
        <em>{Math.round(progress())}%</em>
      </aside>
    </Show>
  );
}
