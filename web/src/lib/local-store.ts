"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * A small JSON value in localStorage, shared live between components and browser tabs.
 * Storage can be unavailable (private mode, blocked): the value then lives in memory only.
 */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // other tabs
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useLocalValue<T>(key: string, fallback: T): [T, (next: T | ((current: T) => T)) => void] {
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null);
  let value = fallback;
  if (raw !== null) {
    try {
      value = JSON.parse(raw) as T;
    } catch {
      value = fallback;
    }
  }
  const set = useCallback(
    (next: T | ((current: T) => T)) => {
      const currentRaw = read(key);
      let current = fallback;
      try {
        if (currentRaw !== null) current = JSON.parse(currentRaw) as T;
      } catch {
        /* corrupted: start over */
      }
      const resolved = typeof next === "function" ? (next as (c: T) => T)(current) : next;
      write(key, resolved === null || resolved === undefined ? null : JSON.stringify(resolved));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  return [value, set];
}
