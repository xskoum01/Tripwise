import { dataFilePath, JsonFileStore, type DocumentStore } from "@/lib/storage/jsonFileStore";
import { getEurotripConfig } from "./config";
import { emptyEurotripState, expiryFor, isEurotripState, rebuild, upsertItineraries, type EurotripState, type StoredEurotrip } from "./store";
import type { EurotripItinerary, EurotripLeg } from "./types";

/** Stored Eurotrips (`.data/eurotrips.json`) behind the DocumentStore interface. Server only. */
export class EurotripRepository {
  constructor(
    private readonly store: DocumentStore<EurotripState>,
    private readonly ttlHours: number,
  ) {}

  async get(id: string): Promise<StoredEurotrip | undefined> {
    return (await this.store.read()).items[id];
  }

  async saveAll(itineraries: EurotripItinerary[], now: Date, minNightsPerStop: number): Promise<StoredEurotrip[]> {
    if (itineraries.length === 0) return [];
    const state = await this.store.update((current) => upsertItineraries(current, itineraries, { now, ttlHours: this.ttlHours, minNightsPerStop }));
    return itineraries.map((it) => state.items[it.id]).filter((item): item is StoredEurotrip => Boolean(item));
  }

  /** Replaces the legs of a stored trip (same route and dates → same id) after a price refresh. */
  async replaceLegs(id: string, legs: EurotripLeg[], now: Date, checked: boolean): Promise<StoredEurotrip | undefined> {
    const state = await this.store.update((current) => {
      const item = current.items[id];
      if (!item) return current;
      const itinerary = rebuild(legs, item.minNightsPerStop);
      // The id is derived from route + dates only, so it cannot change here.
      const lastCheckedAt = checked ? now.toISOString() : item.lastCheckedAt;
      const next: StoredEurotrip = { ...item, itinerary, lastCheckedAt, expiresAt: checked ? expiryFor(itinerary, now, this.ttlHours) : item.expiresAt };
      return { ...current, items: { ...current.items, [id]: next } };
    });
    return state.items[id];
  }
}

let singleton: EurotripRepository | undefined;

export function getEurotripRepository(): EurotripRepository {
  if (!singleton) {
    const config = getEurotripConfig();
    singleton = new EurotripRepository(new JsonFileStore<EurotripState>(dataFilePath(config.dataDir, "eurotrips.json"), emptyEurotripState, isEurotripState), config.ttlHours);
  }
  return singleton;
}
