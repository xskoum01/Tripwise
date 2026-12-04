import { defaultCriteria, type WatchRuleDraft } from "@/lib/watch/model";
import type { EurotripSnapshot } from "@/lib/watch/matching";
import type { OriginAirport } from "@/lib/search/types";
import { stopsTitle } from "./itinerary";
import type { EurotripItinerary } from "./types";

/**
 * "Hlídat tento výlet" — a watch rule for this exact Eurotrip (same legs and
 * dates). The watchlist compares only prices the Eurotrip module hands it
 * (`eurotripSnapshot`); it never searches by itself. Pure, client-safe.
 */
export function eurotripWatchDraft(itinerary: EurotripItinerary, adults: number): WatchRuleDraft {
  const title = `Eurotrip: ${stopsTitle(itinerary)}`;
  return {
    kind: "eurotrip",
    title,
    criteria: defaultCriteria({
      origins: [itinerary.origin as OriginAirport],
      returnAirports: [itinerary.returnAirport],
      dates: { mode: "exact", departDate: itinerary.startDate, returnDate: itinerary.legs[itinerary.legs.length - 1].date },
      minNights: itinerary.metrics.totalNights,
      maxNights: itinerary.metrics.totalNights,
      passengers: Math.max(1, adults),
    }),
    eurotrip: { eurotripId: itinerary.id, title },
    source: { type: "trip-detail", ref: itinerary.id },
    baselinePriceCzk: itinerary.metrics.flightTotalCzk,
  };
}

/** Current stored price of a Eurotrip for the watchlist (sum of leg prices per person). */
export function eurotripSnapshot(itinerary: EurotripItinerary, lastCheckedAt: string): EurotripSnapshot {
  return { eurotripId: itinerary.id, priceCzk: itinerary.metrics.flightTotalCzk, at: lastCheckedAt, title: stopsTitle(itinerary) };
}
