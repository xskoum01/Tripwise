"use client";

import type { AccommodationPresetId } from "@/lib/accommodation/booking";
import type { BaggageOption, OriginAirport } from "@/lib/search/types";
import { createLocalStore } from "@/lib/storage/localStore";
import { DEFAULT_PREFERENCES, migratePreferences, type Preferences } from "./model";

export { ACCOMMODATION_OPTIONS, BAGGAGE_OPTIONS, DEFAULT_PREFERENCES, ORIGIN_OPTIONS, searchDefaults } from "./model";
export type { Preferences } from "./model";

/**
 * User preferences (Nastavení), stored only in this browser. Older stored
 * versions are migrated on read; the next change saves the current version.
 */
export const preferencesStore = createLocalStore<unknown>("tripwise_preferences", DEFAULT_PREFERENCES, (value): value is unknown => migratePreferences(value) !== undefined);

/** Latest preferences outside React rendering (e.g. inside an async handler). */
export function currentPreferences(): Preferences {
  return migratePreferences(preferencesStore.get()) ?? DEFAULT_PREFERENCES;
}

export type PreferencesPatch = Partial<{
  defaultOrigins: OriginAirport[];
  adults: number;
  preferDirect: boolean;
  avoidEarlyFlights: boolean;
  baggage: BaggageOption;
  accommodation: AccommodationPresetId;
}>;

export function usePreferences() {
  const preferences = migratePreferences(preferencesStore.useValue()) ?? DEFAULT_PREFERENCES;
  return {
    preferences,
    update: (patch: PreferencesPatch) => preferencesStore.set((current: unknown) => ({ ...(migratePreferences(current) ?? DEFAULT_PREFERENCES), ...patch })),
    reset: () => preferencesStore.set(DEFAULT_PREFERENCES),
  };
}
