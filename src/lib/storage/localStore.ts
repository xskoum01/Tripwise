"use client";

import { useSyncExternalStore } from "react";

/**
 * Tiny localStorage-backed store usable with `useSyncExternalStore`.
 * Keeps a cached parsed snapshot (stable reference between renders), syncs
 * across tabs via the `storage` event and degrades gracefully when storage
 * is unavailable (private mode, quota, SSR).
 */
export type LocalStore<T> = {
  get(): T;
  set(next: T | ((current: T) => T)): void;
  subscribe(listener: () => void): () => void;
  useValue(): T;
};

export function createLocalStore<T>(key: string, initial: T, validate: (value: unknown) => value is T): LocalStore<T> {
  let cache: { raw: string | null; value: T } | undefined;
  const listeners = new Set<() => void>();

  function readRaw(): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function get(): T {
    if (typeof window === "undefined") return initial;
    const raw = readRaw();
    if (cache && cache.raw === raw) return cache.value;
    let value = initial;
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (validate(parsed)) value = parsed;
      } catch {
        value = initial;
      }
    }
    cache = { raw, value };
    return value;
  }

  function emit() {
    listeners.forEach((listener) => listener());
  }

  function set(next: T | ((current: T) => T)) {
    const value = typeof next === "function" ? (next as (current: T) => T)(get()) : next;
    const raw = JSON.stringify(value);
    try {
      window.localStorage.setItem(key, raw);
    } catch {
      // Storage unavailable — keep the in-memory value for this session.
    }
    cache = { raw, value };
    emit();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  function useValue(): T {
    return useSyncExternalStore(subscribe, get, () => initial);
  }

  return { get, set, subscribe, useValue };
}
