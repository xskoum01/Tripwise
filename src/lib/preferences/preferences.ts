"use client";

import type { OriginAirport } from "@/lib/search/types";
import { createLocalStore } from "@/lib/storage/localStore";

/** User preferences (Nastavení), stored locally in the browser. */
export type Preferences = {
  version: 1;
  /** Default departure airports for the intelligent search. */
  defaultOrigins: OriginAirport[];
  /** Default number of travellers for cost estimates and Booking.com links. */
  adults: number;
};

export const ORIGIN_OPTIONS: Array<{ code: OriginAirport; label: string }> = [
  { code: "PRG", label: "Praha" },
  { code: "BRQ", label: "Brno" },
  { code: "PED", label: "Pardubice" },
  { code: "OSR", label: "Ostrava" },
  { code: "VIE", label: "Vídeň" },
  { code: "BTS", label: "Bratislava" },
  { code: "KTW", label: "Katovice" },
];

export const DEFAULT_PREFERENCES: Preferences = { version: 1, defaultOrigins: ["PRG", "VIE"], adults: 2 };

function isPreferences(value: unknown): value is Preferences {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Preferences;
  return v.version === 1 && Array.isArray(v.defaultOrigins) && typeof v.adults === "number";
}

export const preferencesStore = createLocalStore<Preferences>("tripwise_preferences", DEFAULT_PREFERENCES, isPreferences);

export function usePreferences() {
  const preferences = preferencesStore.useValue();
  return {
    preferences,
    update: (patch: Partial<Omit<Preferences, "version">>) => preferencesStore.set((current) => ({ ...current, ...patch })),
    reset: () => preferencesStore.set(DEFAULT_PREFERENCES),
  };
}
