"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  listSavedSearches,
  saveSearch,
  deleteSavedSearch,
  updateSavedSearch,
  createSavedSearchFromWish,
  type SavedSearch,
} from "./storage";

export type { SavedSearch };

// The storage layer reads/writes localStorage directly. This hook exposes it
// through useSyncExternalStore so server render (no storage → []) and client
// hydration agree, and every component using the hook stays in sync.
const STORAGE_KEY = "tripwise_saved_searches";
const EMPTY: SavedSearch[] = [];
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: SavedSearch[] } | undefined;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function getSnapshot(): SavedSearch[] {
  const raw = readRaw();
  if (!cache || cache.raw !== raw) cache = { raw, value: listSavedSearches() };
  return cache.value;
}

function getServerSnapshot(): SavedSearch[] {
  return EMPTY;
}

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSavedSearches() {
  const searches = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const reload = useCallback(() => notify(), []);

  const save = useCallback((wish: string, title?: string): SavedSearch => {
    const created = createSavedSearchFromWish(wish, title);
    saveSearch(created);
    notify();
    return created;
  }, []);

  const remove = useCallback((id: string): void => {
    deleteSavedSearch(id);
    notify();
  }, []);

  const update = useCallback((id: string, patch: Partial<Omit<SavedSearch, "id">>): void => {
    updateSavedSearch(id, patch);
    notify();
  }, []);

  return { searches, save, remove, update, refresh: reload };
}
