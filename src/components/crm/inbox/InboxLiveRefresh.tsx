"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Keeps /ops/inbox current while the AI is reading or a bulk filing runs (owner 2026-12-11: the «AI is reading … don't
 * file yet» note only appeared after a manual reload, and letters got filed meanwhile). Refreshes every few seconds
 * while something runs, and once more when it ends, so the new suggestions show without a reload.
 */
export function InboxLiveRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  const was = useRef(active);
  useEffect(() => {
    if (was.current && !active) router.refresh();
    was.current = active;
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [active, router]);
  return null;
}
