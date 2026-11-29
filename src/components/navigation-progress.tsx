"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

function ProgressBarInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [active, setActive] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const safetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentKey = `${pathname}?${searchParams.toString()}`;
  const prevKeyRef = useRef(currentKey);

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (safetyRef.current) {
      clearTimeout(safetyRef.current);
      safetyRef.current = null;
    }
  }, []);

  const startProgress = useCallback(() => {
    clearTimers();
    setActive(true);
    setProgress(24);

    timerRef.current = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) return prev;
        return Math.min(90, prev + Math.max(2, (90 - prev) * 0.18));
      });
    }, 110);

    safetyRef.current = setTimeout(() => {
      clearTimers();
      setActive(false);
      setProgress(0);
    }, 8000);
  }, [clearTimers]);

  useEffect(() => {
    if (prevKeyRef.current === currentKey) return;
    prevKeyRef.current = currentKey;
    clearTimers();

    const finishTimer = setTimeout(() => setProgress(100), 0);
    const hideTimer = setTimeout(() => {
      setActive(false);
      setProgress(0);
    }, 180);

    return () => {
      clearTimeout(finishTimer);
      clearTimeout(hideTimer);
    };
  }, [currentKey, clearTimers]);

  useEffect(() => {
    function handleAnchorClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
        return;
      }

      try {
        const dest = new URL(anchor.href, window.location.origin);
        if (dest.origin !== window.location.origin) return;
        const destKey = `${dest.pathname}?${dest.searchParams.toString()}`;
        if (destKey === prevKeyRef.current) return;
        startProgress();
      } catch {
        // Ignore malformed URLs
      }
    }

    function handleCustomStart() {
      startProgress();
    }

    document.addEventListener("click", handleAnchorClick, true);
    window.addEventListener("ssph-nav-start", handleCustomStart);
    return () => {
      document.removeEventListener("click", handleAnchorClick, true);
      window.removeEventListener("ssph-nav-start", handleCustomStart);
      clearTimers();
    };
  }, [startProgress, clearTimers]);

  if (!active && progress === 0) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 right-0 top-0 z-50 h-0.5 bg-transparent"
    >
      <div
        className="h-full bg-gradient-to-r from-[#2563EB] via-sky-400 to-[#2563EB] shadow-[0_0_8px_rgba(37,99,235,0.6)] transition-all duration-150 ease-out"
        style={{
          width: `${progress}%`,
          opacity: active ? 1 : 0,
        }}
      />
    </div>
  );
}

/** Triggers a lightweight top progress bar immediately whenever internal navigation begins. */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <ProgressBarInner />
    </Suspense>
  );
}

export function notifyNavigationStart() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("ssph-nav-start"));
  }
}
