import { getDestinationProfile } from "@/lib/destinations/profiles";
import { czechAirlineNames, originName } from "@/lib/format/czech";
import type { ItineraryOption } from "@/lib/search/types";
import { offerIdFor } from "./offerId";
import type { CatalogueOffer, DiscoverySource } from "./types";

const HOUR_MS = 60 * 60 * 1000;

/**
 * Expiry = the earlier of (a) lastChecked + TTL and (b) the start of the
 * departure day — a trip that is leaving today can no longer be planned.
 */
export function computeExpiry(lastCheckedAt: string, departDate: string, ttlHours: number): string {
  const byTtl = new Date(lastCheckedAt).getTime() + ttlHours * HOUR_MS;
  const byDeparture = new Date(`${departDate}T00:00:00Z`).getTime();
  return new Date(Math.min(byTtl, byDeparture)).toISOString();
}

/** Converts a real, priced itinerary from the search engine into a catalogue offer. */
export function offerFromItinerary(trip: ItineraryOption, options: { now: Date; source: DiscoverySource; ttlHours: number }): CatalogueOffer {
  // When the price was really observed: a catalogue offer echoed back by a search
  // (itineraryFromOffer sets checkedAt) keeps its original time — serving it again
  // is not a new price check.
  const observed = trip.checkedAt ? Date.parse(trip.checkedAt) : NaN;
  const nowIso = (Number.isFinite(observed) && observed < options.now.getTime() ? new Date(observed) : options.now).toISOString();
  const profile = getDestinationProfile(trip.destinationAirportCode, { city: trip.destination, country: trip.country });
  const priceCzk = Math.round(trip.priceCzk ?? 0);

  return {
    id: offerIdFor(trip),
    origin: trip.origin,
    originCity: originName(trip.origin),
    destinationCode: trip.destinationAirportCode,
    city: profile.city,
    country: profile.country,
    categories: profile.categories,
    airportNote: profile.airportNote,
    departDate: trip.dates.depart,
    returnDate: trip.dates.return,
    nights: trip.nights,
    priceCzk,
    originalPrice: trip.originalPrice ?? (trip.totalPrice !== undefined && trip.currency ? { amount: trip.totalPrice, currency: trip.currency } : undefined),
    totalTripEstimateCzk: trip.totalTripEstimateCzk !== undefined ? Math.round(trip.totalTripEstimateCzk) : undefined,
    costEstimate: trip.tripCostEstimate,
    weather:
      trip.weatherConfidence && trip.weatherConfidence !== "unknown"
        ? {
            maxTempC: trip.expectedTemperatureC,
            minTempC: trip.expectedMinTemperatureC,
            precipitationMmPerDay: trip.expectedPrecipitationMmPerDay,
            sunshineHoursPerDay: trip.expectedSunshineHoursPerDay,
            rainyDays: trip.expectedRainyDays,
            confidence: trip.weatherConfidence,
            sampleYears: trip.weatherSampleYears,
          }
        : undefined,
    flight: {
      airline: trip.airline,
      direct: trip.direct,
      outbound: trip.outboundSegments ?? [],
      inbound: trip.inboundSegments ?? [],
      departureTime: trip.departureTime,
      returnTime: trip.returnTime,
      baggageIncluded: trip.baggageIncluded,
      completeness: trip.completeness ?? "complete",
      stops: trip.stops,
      durationMinutes: trip.flightDurationMinutes,
    },
    source: {
      provider: trip.provider,
      sourceName: String(trip.source),
      sourceConfidence: trip.sourceConfidence,
      availabilityStatus: trip.availabilityStatus,
      priceStatus: trip.priceStatus,
      url: trip.deepLink ?? trip.sourceUrl,
      links: trip.publicLinks,
      sourceDataAt: trip.sourceDataAt,
      linkType: trip.linkType,
      linkNote: trip.linkNote,
      availabilityNote: trip.availabilityNote,
      warnings: trip.warnings ?? [],
    },
    discoveredVia: [options.source],
    firstSeenAt: nowIso,
    lastCheckedAt: nowIso,
    expiresAt: computeExpiry(nowIso, trip.dates.depart, options.ttlHours),
    priceHistory: [{ at: nowIso, priceCzk, source: options.source }],
  };
}

/**
 * Re-applies current display data (Czech names, categories) to a stored offer,
 * so offers saved before a profile was added or fixed show the right names.
 */
export function withCurrentDisplay(offer: CatalogueOffer): CatalogueOffer {
  const profile = getDestinationProfile(offer.destinationCode, { city: offer.city, country: offer.country });
  return {
    ...offer,
    city: profile.city,
    country: profile.country || offer.country,
    categories: profile.categories,
    airportNote: profile.airportNote,
    flight: { ...offer.flight, airline: czechAirlineNames(offer.flight.airline) },
  };
}
