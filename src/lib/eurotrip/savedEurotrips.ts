"use client";

import { useCallback, useMemo } from "react";
import { createLocalStore } from "@/lib/storage/localStore";
import type { EurotripItinerary } from "./types";

/**
 * Saved Eurotrips (per browser, localStorage). Each entry keeps a snapshot of
 * the itinerary at save time, so it stays viewable after the stored trip
 * expires on the server. Separate from the round-trip favourites.
 */
export type SavedEurotrip = { id: string; savedAt: string; flightTotalAtSave: number; snapshot: EurotripItinerary };

type SavedState = { version: 1; items: SavedEurotrip[] };

const MAX_SAVED = 30;

function isState(value: unknown): value is SavedState {
  return typeof value === "object" && value !== null && (value as SavedState).version === 1 && Array.isArray((value as SavedState).items);
}

const EMPTY: SavedState = { version: 1, items: [] };
export const savedEurotripsStore = createLocalStore<SavedState>("tripwise_eurotrips", EMPTY, isState);

export function useSavedEurotrips() {
  const state = savedEurotripsStore.useValue();
  const ids = useMemo(() => new Set(state.items.map((item) => item.id)), [state.items]);
  const isSaved = useCallback((id: string) => ids.has(id), [ids]);

  const save = useCallback((itinerary: EurotripItinerary) => {
    savedEurotripsStore.set((current) => {
      const rest = current.items.filter((item) => item.id !== itinerary.id);
      const existing = current.items.find((item) => item.id === itinerary.id);
      const entry: SavedEurotrip = { id: itinerary.id, savedAt: existing?.savedAt ?? new Date().toISOString(), flightTotalAtSave: existing?.flightTotalAtSave ?? itinerary.metrics.flightTotalCzk, snapshot: itinerary };
      return { ...current, items: [entry, ...rest].slice(0, MAX_SAVED) };
    });
  }, []);

  const remove = useCallback((id: string) => {
    savedEurotripsStore.set((current) => ({ ...current, items: current.items.filter((item) => item.id !== id) }));
  }, []);

  return { items: state.items, isSaved, save, remove };
}
