import { onCleanup, onMount } from "solid-js";

/**
 * FluExperience — one owner for the editorial interaction layer:
 * pointer cursor, local spotlight, 3D tilt, and scroll reveal.
 * Everything is opt-in for fine pointers and is disabled by motion prefs.
 */
export function FluExperience() {
  onMount(() => {
    const root = document.documentElement;
    root.dataset.fluReady = "on";
    const main = document.querySelector<HTMLElement>("#main-content");
    const mqMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
    const mqFine = window.matchMedia?.("(pointer: fine)") ?? null;
    const reduced = (): boolean =>
      root.dataset.motion === "reduced" ||
      root.dataset.motion === "off" ||
      Boolean(mqMotion?.matches);
    const finePointer = (): boolean => Boolean(mqFine?.matches) && !("ontouchstart" in window);

    // ---- custom cursor ----------------------------------------------------
    const dot = document.createElement("div");
    dot.className = "flu-cursor";
    dot.setAttribute("aria-hidden", "true");
    const ring = document.createElement("div");
    ring.className = "flu-cursor flu-cursor--ring";
    ring.setAttribute("aria-hidden", "true");
    document.body.append(dot, ring);

    const syncCursor = (): void => {
      const on = finePointer() && !reduced();
      root.dataset.fluCursor = on ? "on" : "off";
      dot.style.opacity = on ? "" : "0";
      ring.style.opacity = on ? "" : "0";
    };
    syncCursor();
    const onMotionChange = (): void => syncCursor();
    mqMotion?.addEventListener?.("change", onMotionChange);
    mqFine?.addEventListener?.("change", onMotionChange);

    let pointerX = window.innerWidth / 2;
    let pointerY = window.innerHeight / 2;
    const onPointerMove = (event: PointerEvent): void => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (!finePointer() || reduced()) return;
      const transform = `translate3d(${pointerX}px, ${pointerY}px, 0) translate(-50%, -50%)`;
      dot.style.transform = transform;
      ring.style.transform = transform;
      const target = event.target as Element | null;
      const interactive = target?.closest?.("a,button,[role=button],input,textarea,select,label,.flu-tilt");
      ring.classList.toggle("is-active", Boolean(interactive));
    };
    const onPointerDown = (): void => { ring.classList.add("is-down"); };
    const onPointerUp = (): void => { ring.classList.remove("is-down"); };
    let currentTilt: HTMLElement | null = null;
    const resetTilt = (): void => {
      if (!currentTilt) return;
      currentTilt.classList.remove("is-tilting");
      currentTilt.style.removeProperty("--flu-rx");
      currentTilt.style.removeProperty("--flu-ry");
      currentTilt.style.removeProperty("--flu-gx");
      currentTilt.style.removeProperty("--flu-gy");
      currentTilt = null;
    };
    let currentMagnetic: HTMLElement | null = null;
    const resetMagnetic = (): void => {
      if (!currentMagnetic) return;
      currentMagnetic.classList.remove("is-magnetic");
      currentMagnetic.style.removeProperty("--flu-mx");
      currentMagnetic.style.removeProperty("--flu-my");
      currentMagnetic = null;
    };
    const onPointerLeave = (): void => {
      dot.style.opacity = "0";
      ring.style.opacity = "0";
      resetTilt();
      resetMagnetic();
    };
    const onPointerEnter = (): void => {
      if (finePointer() && !reduced()) {
        dot.style.opacity = "";
        ring.style.opacity = "";
      }
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    document.addEventListener("pointerenter", onPointerEnter, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave, { passive: true });

    // ---- spotlight + tilt on the main surface ------------------------------
    const onMainMove = (event: PointerEvent): void => {
      if (!main) return;
      const rect = main.getBoundingClientRect();
      root.style.setProperty("--flu-px", `${event.clientX - rect.left}px`);
      root.style.setProperty("--flu-py", `${event.clientY - rect.top}px`);
      if (reduced() || !finePointer()) { resetTilt(); resetMagnetic(); return; }
      const target = event.target as Element | null;
      const magnetic = (target?.closest?.("[data-magnetic]") as HTMLElement | null) ?? null;
      if (magnetic !== currentMagnetic) {
        resetMagnetic();
        currentMagnetic = magnetic;
      }
      if (magnetic) {
        const mr = magnetic.getBoundingClientRect();
        const mx = Math.min(1, Math.max(-1, (event.clientX - (mr.left + mr.width / 2)) / Math.max(1, mr.width / 2)));
        const my = Math.min(1, Math.max(-1, (event.clientY - (mr.top + mr.height / 2)) / Math.max(1, mr.height / 2)));
        magnetic.classList.add("is-magnetic");
        magnetic.style.setProperty("--flu-mx", `${mx * 5}px`);
        magnetic.style.setProperty("--flu-my", `${my * 4}px`);
      }
      const tilt = (target?.closest?.("[data-tilt]") as HTMLElement | null) ?? null;
      if (tilt !== currentTilt) {
        resetTilt();
        currentTilt = tilt;
      }
      if (!tilt) return;
      const r = tilt.getBoundingClientRect();
      const px = Math.min(1, Math.max(0, (event.clientX - r.left) / r.width));
      const py = Math.min(1, Math.max(0, (event.clientY - r.top) / r.height));
      tilt.classList.add("is-tilting");
      tilt.style.setProperty("--flu-ry", `${(px - 0.5) * 5}deg`);
      tilt.style.setProperty("--flu-rx", `${-(py - 0.5) * 5}deg`);
      tilt.style.setProperty("--flu-gx", `${px * 100}%`);
      tilt.style.setProperty("--flu-gy", `${py * 100}%`);
    };
    const onMainLeave = (): void => { resetTilt(); resetMagnetic(); };
    main?.addEventListener("pointermove", onMainMove, { passive: true });
    main?.addEventListener("pointerleave", onMainLeave, { passive: true });

    // ---- scroll reveal -----------------------------------------------------
    const observed = new WeakSet<Element>();
    const io: IntersectionObserver | null = typeof IntersectionObserver === "undefined"
      ? null
      : new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add("is-inview");
            io?.unobserve(entry.target);
          }
        },
        { root: main, rootMargin: "0px 0px -7% 0px", threshold: 0.04 },
      );
    const scan = (): void => {
      main?.querySelectorAll("[data-reveal]").forEach((el) => {
        if (observed.has(el)) return;
        observed.add(el);
        if (reduced() || !io) el.classList.add("is-inview");
        else io.observe(el);
      });
    };
    scan();
    const mo = new MutationObserver(() => scan());
    if (main) mo.observe(main, { childList: true, subtree: true });

    onCleanup(() => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointerenter", onPointerEnter);
      document.documentElement.removeEventListener("pointerleave", onPointerLeave);
      mqMotion?.removeEventListener?.("change", onMotionChange);
      mqFine?.removeEventListener?.("change", onMotionChange);
      main?.removeEventListener("pointermove", onMainMove);
      main?.removeEventListener("pointerleave", onMainLeave);
      io?.disconnect();
      mo.disconnect();
      resetTilt();
      resetMagnetic();
      dot.remove();
      ring.remove();
      delete root.dataset.fluCursor;
      delete root.dataset.fluReady;
    });
  });
  return null;
}
