"use client";

import { useSyncExternalStore } from "react";
import { localIsoDate } from "@/lib/format";

/**
 * A coarse, shared clock. Reading the time during render is impure (and is
 * not allowed while Next.js prerenders), so components subscribe to it
 * instead. It ticks once a minute, which is plenty for "2 hours ago" labels
 * and for noticing that the date has changed.
 */
const TICK_MS = 60_000;
let now = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((notify) => notify());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

function getSnapshot() {
  if (now === 0) now = Date.now();
  return now;
}

/** Current time in ms; `null` on the server and during hydration. */
export function useNow(): number | null {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

/** The viewer's local date (YYYY-MM-DD); `null` until mounted. */
export function useToday(): string | null {
  const current = useNow();
  return current === null ? null : localIsoDate(new Date(current));
}
