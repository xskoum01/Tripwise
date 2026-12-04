import { checkSchedule, hasSchedule, tripTimesFrom } from "@/lib/search/schedule";
import { matchesExploreScope } from "@/lib/search/regionScopes";
import type { ItineraryOption, TravelSearchRequest } from "@/lib/search/types";
import { freshnessOf } from "./catalogue";
import type { CatalogueOffer } from "./types";

/**
 * Reuse of fresh catalogue offers before spending paid API credits.
 * An offer "satisfies" a request when it is fresh and matches the request's
 * origins, dates, length, destination and flight budget.
 */

export function offerMatchesRequest(offer: CatalogueOffer, request: TravelSearchRequest, now: Date): boolean {
  const freshness = freshnessOf(offer, now);
  if (freshness !== "fresh" && freshness !== "aging") return false;
  if (!request.origins.includes(offer.origin)) return false;
  if (request.dateFrom && offer.departDate < request.dateFrom) return false;
  if (request.dateTo && offer.departDate > request.dateTo) return false;
  if (request.minNights !== undefined && offer.nights < request.minNights) return false;
  if (request.maxNights !== undefined && offer.nights > request.maxNights) return false;
  if (request.destinationCodes?.length && !request.destinationCodes.includes(offer.destinationCode)) return false;
  if (request.destinationAreaLabel && offer.country !== request.destinationAreaLabel) return false;
  if (!matchesExploreScope(request.exploreScope, { code: offer.destinationCode, country: offer.country })) return false;
  if (request.destinationMode === "sea" && !offer.categories.includes("sea")) return false;
  if (request.destinationMode === "cityBreak" && !offer.categories.includes("city")) return false;
  if (request.destinationMode === "warm" && (offer.weather?.maxTempC ?? -Infinity) < (request.minTemperatureC ?? 18)) return false;
  if (request.minTemperatureC !== undefined && (offer.weather?.maxTempC ?? -Infinity) < request.minTemperatureC) return false;
  if (request.directOnly && !offer.flight.direct) return false;
  // Weekdays, times and the return deadline: a strict violation never comes back from the catalogue.
  if (hasSchedule(request) && checkSchedule(tripTimesFrom({ departDate: offer.departDate, returnDate: offer.returnDate, outbound: offer.flight.outbound, inbound: offer.flight.inbound }), request).status === "violated") return false;
  if (request.maxBudget !== undefined) {
    if ((request.budgetType ?? "flight") === "total") {
      if (offer.totalTripEstimateCzk === undefined || offer.totalTripEstimateCzk > request.maxBudget) return false;
    } else if (offer.priceCzk > request.maxBudget) return false;
  }
  return true;
}

/** Converts a stored offer back into the search pipeline's itinerary model. */
export function itineraryFromOffer(offer: CatalogueOffer): ItineraryOption {
  const mode = offer.categories.includes("sea") ? "sea" : offer.categories.includes("city") ? "cityBreak" : "any";
  return {
    id: offer.id,
    provider: offer.source.provider,
    source: offer.source.sourceName,
    availabilityStatus: offer.source.availabilityStatus,
    priceStatus: offer.source.priceStatus,
    sourceConfidence: offer.source.sourceConfidence,
    completeness: offer.flight.completeness ?? "complete",
    linkType: offer.source.linkType,
    linkNote: offer.source.linkNote,
    availabilityNote: offer.source.availabilityNote,
    origin: offer.origin,
    destinationAirportCode: offer.destinationCode,
    destination: offer.city,
    country: offer.country,
    destinationType: mode,
    destinationMode: mode,
    dates: { depart: offer.departDate, return: offer.returnDate },
    month: Number(offer.departDate.slice(5, 7)),
    nights: offer.nights,
    totalPrice: offer.priceCzk,
    currency: "CZK",
    priceCzk: offer.priceCzk,
    originalPrice: offer.originalPrice,
    airline: offer.flight.airline,
    sourceUrl: offer.source.url,
    deepLink: offer.source.url,
    publicLinks: offer.source.links,
    sourceDataAt: offer.source.sourceDataAt ?? offer.lastCheckedAt,
    checkedAt: offer.lastCheckedAt,
    departureTime: offer.flight.departureTime,
    returnTime: offer.flight.returnTime,
    direct: offer.flight.direct,
    weekendFit: offer.nights <= 3 ? 85 : 60,
    destinationValue: 70,
    reliability: 75,
    segments: [...offer.flight.outbound, ...offer.flight.inbound],
    outboundSegments: offer.flight.outbound,
    inboundSegments: offer.flight.inbound,
    passengers: 1,
    isReturn: true,
    expectedTemperatureC: offer.weather?.maxTempC,
    expectedMinTemperatureC: offer.weather?.minTempC,
    expectedPrecipitationMmPerDay: offer.weather?.precipitationMmPerDay,
    expectedSunshineHoursPerDay: offer.weather?.sunshineHoursPerDay,
    expectedRainyDays: offer.weather?.rainyDays,
    weatherSampleYears: offer.weather?.sampleYears,
    weatherConfidence: offer.weather?.confidence ?? "unknown",
    warnings: [`Z katalogu Tripwise — cena zkontrolována ${offer.lastCheckedAt.slice(0, 16).replace("T", " ")} UTC.`],
  };
}
