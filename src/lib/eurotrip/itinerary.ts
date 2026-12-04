import { getDestinationProfile } from "@/lib/destinations/profiles";
import { nightsLabel, originGenitive, originName } from "@/lib/format/czech";
import { estimateEurotripCosts } from "./costs";
import type { CoordinateLookup } from "./geo";
import { eurotripId } from "./identity";
import { computeMetrics } from "./routeScoring";
import { staysOf } from "./stays";
import type { EurotripItinerary, EurotripLeg } from "./types";

/**
 * Complete journey (stops + flight home) → itinerary with stays, cost
 * estimate, metrics and notes. Pure; also used after a leg price refresh.
 */
export function buildItinerary(legs: EurotripLeg[], lookup: CoordinateLookup, minNightsPerStop?: number): EurotripItinerary {
  const origin = legs[0].from;
  const returnAirport = legs[legs.length - 1].to;
  const stays = staysOf(legs);
  const costs = estimateEurotripCosts(legs, stays, origin, returnAirport);
  const warnings: string[] = [];
  if (returnAirport !== origin) warnings.push(`Návrat do ${originGenitive(returnAirport)}, ne do ${originGenitive(origin)}.`);
  for (const leg of legs) {
    if ((leg.stops ?? 0) >= 2) warnings.push(`Let ${leg.from} → ${leg.to} má ${leg.stops} přestupy.`);
  }
  if (minNightsPerStop !== undefined) {
    for (const stay of stays) {
      if (stay.nights < minNightsPerStop) warnings.push(`V ${stay.city} zbývá po upřesnění letu jen ${nightsLabel(stay.nights)}.`);
    }
  }
  return {
    id: eurotripId(legs),
    origin,
    returnAirport,
    legs,
    stays,
    startDate: legs[0].date,
    endDate: legs[legs.length - 1].arrivalDate ?? legs[legs.length - 1].date,
    metrics: computeMetrics(legs, stays, costs, lookup),
    costLines: costs.lines,
    warnings,
  };
}

/** "Barcelona, Milán a Neapol" */
export function stopsTitle(itinerary: Pick<EurotripItinerary, "stays">): string {
  const names = itinerary.stays.map((s) => s.city);
  if (names.length <= 1) return names[0] ?? "Eurotrip";
  return `${names.slice(0, -1).join(", ")} a ${names[names.length - 1]}`;
}

/** Display city of an airport code (departure airports in Czech, destinations from our metadata). */
export function placeName(code: string): string {
  const origin = originName(code);
  return origin !== code ? origin : getDestinationProfile(code).city;
}
