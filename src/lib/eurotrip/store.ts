import { coordinateLookup } from "./geo";
import { buildItinerary } from "./itinerary";
import { legKey } from "./identity";
import type { EurotripItinerary, EurotripLeg, LegPriceObservation } from "./types";

/**
 * Persistence model of found Eurotrips (pure). The JSON file lives in
 * `.data/eurotrips.json`, separate from the round-trip discovery catalogue.
 *
 *  - identity: the itinerary id (ordered legs' route + date), so a new search
 *    finding the same legs updates the stored trip instead of duplicating it
 *  - every leg keeps its source price/currency and a short price history
 *  - a trip expires `ttlHours` after its last check, or on its first departure day
 */

export type StoredEurotrip = {
  itinerary: EurotripItinerary;
  createdAt: string;
  lastCheckedAt: string;
  expiresAt: string;
  minNightsPerStop: number;
};

export type EurotripState = { version: 1; items: Record<string, StoredEurotrip> };

export const MAX_STORED = 500;
export const PRUNE_AFTER_DAYS = 14;
const MAX_HISTORY = 20;

export function emptyEurotripState(): EurotripState {
  return { version: 1, items: {} };
}

export function isEurotripState(value: unknown): value is EurotripState {
  return typeof value === "object" && value !== null && (value as EurotripState).version === 1 && typeof (value as EurotripState).items === "object" && (value as EurotripState).items !== null;
}

export function expiryFor(itinerary: Pick<EurotripItinerary, "startDate">, checkedAt: Date, ttlHours: number): string {
  const ttl = checkedAt.getTime() + ttlHours * 3_600_000;
  const departure = new Date(`${itinerary.startDate}T00:00:00Z`).getTime();
  return new Date(Math.min(ttl, departure)).toISOString();
}

export function isStoredExpired(item: Pick<StoredEurotrip, "expiresAt">, now: Date): boolean {
  return now.getTime() >= new Date(item.expiresAt).getTime();
}

function observation(leg: EurotripLeg): LegPriceObservation {
  return { at: leg.observedAt, priceCzk: leg.priceCzk, source: leg.source };
}

function withHistory(leg: EurotripLeg, previous?: EurotripLeg): EurotripLeg {
  const history = [...(previous?.priceHistory ?? (previous ? [observation(previous)] : []))];
  const last = history[history.length - 1];
  if (!last || last.at !== leg.observedAt || last.priceCzk !== leg.priceCzk) history.push(observation(leg));
  return { ...leg, priceHistory: history.slice(-MAX_HISTORY) };
}

/**
 * Merges freshly found legs into a stored leg list. A concrete (complete)
 * flight is never replaced by a price-only overview price of the same route
 * and day — that price belongs to "the cheapest flight that day", not to it.
 */
export function mergeLegs(stored: EurotripLeg[] | undefined, fresh: EurotripLeg[]): EurotripLeg[] {
  const byKey = new Map((stored ?? []).map((leg) => [legKey(leg), leg] as const));
  return fresh.map((leg) => {
    const previous = byKey.get(legKey(leg));
    if (previous?.completeness === "complete" && leg.completeness === "price-only") return previous;
    return withHistory(leg, previous);
  });
}

export function rebuild(legs: EurotripLeg[], minNightsPerStop: number): EurotripItinerary {
  const coords = Object.fromEntries(legs.filter((l) => l.toCoords).map((l) => [l.to, l.toCoords] as const));
  return buildItinerary(legs, coordinateLookup(coords), minNightsPerStop);
}

export function upsertItineraries(state: EurotripState, itineraries: EurotripItinerary[], options: { now: Date; ttlHours: number; minNightsPerStop: number }): EurotripState {
  const items = { ...state.items };
  const nowIso = options.now.toISOString();
  for (const itinerary of itineraries) {
    const existing = items[itinerary.id];
    const legs = mergeLegs(existing?.itinerary.legs, itinerary.legs);
    const merged = existing ? rebuild(legs, options.minNightsPerStop) : { ...itinerary, legs };
    items[itinerary.id] = {
      itinerary: merged,
      createdAt: existing?.createdAt ?? nowIso,
      lastCheckedAt: nowIso,
      expiresAt: expiryFor(merged, options.now, options.ttlHours),
      minNightsPerStop: options.minNightsPerStop,
    };
  }
  return prune({ ...state, items }, options.now);
}

/** Drops long-expired trips and keeps the file bounded. */
export function prune(state: EurotripState, now: Date): EurotripState {
  const cutoff = now.getTime() - PRUNE_AFTER_DAYS * 86_400_000;
  const kept = Object.values(state.items)
    .filter((item) => new Date(item.expiresAt).getTime() >= cutoff)
    .sort((a, b) => b.lastCheckedAt.localeCompare(a.lastCheckedAt))
    .slice(0, MAX_STORED);
  return { ...state, items: Object.fromEntries(kept.map((item) => [item.itinerary.id, item])) };
}
