import type { ItineraryOption, SearchResponse } from "@/lib/search/types";

/**
 * Only real, priced offers may enter the discovery catalogue or be shown as
 * offers. Mock/demo data, Duffel sandbox results and search-only airline links
 * are rejected here — this is the single gate that enforces the
 * "never show illustrative prices as real offers" rule.
 */
export function isRealPricedItinerary(trip: ItineraryOption): boolean {
  if (trip.isSandbox) return false;
  if (trip.provider === "mock" || trip.provider === "airline-search-link") return false;
  if (trip.availabilityStatus === "mock") return false;
  if (trip.sourceConfidence === "demo" || trip.sourceConfidence === "search-only" || trip.sourceConfidence === "official-test") return false;
  if (trip.priceCzk === undefined || !Number.isFinite(trip.priceCzk) || trip.priceCzk <= 0) return false;
  if (!trip.dates?.depart || !trip.dates?.return) return false;
  return true;
}

/** All real priced itineraries contained in a search response (any section). */
export function realItinerariesFromResponse(response: SearchResponse): ItineraryOption[] {
  const candidates = [
    ...(response.results ?? []),
    ...(response.indicativeResults ?? []),
    ...(response.relaxedResults ?? []),
    ...(response.offTopicResults ?? []),
  ];
  return candidates.filter(isRealPricedItinerary);
}
