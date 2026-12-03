import { mergeItineraries } from "@/lib/discovery/catalogue";
import { getDiscoveryConfig } from "@/lib/discovery/config";
import { offerFromItinerary, withCurrentDisplay } from "@/lib/discovery/offerFactory";
import { getCatalogueRepository } from "@/lib/discovery/repository";
import type { CatalogueOffer } from "@/lib/discovery/types";
import { enrichWeather } from "@/lib/weather/openMeteoService";
import { estimateTripTotalCost } from "@/lib/search/tripCost";
import { normalizeCurrency } from "@/lib/search/postProcessResults";
import { CreditBudget } from "./budget";
import { getSerpApiClient } from "./client";
import { getSerpApiConfig } from "./config";
import { SerpApiError } from "./errors";
import { fetchBookingChoices, searchRoundTrip, type RoundTripQuery } from "./flightsService";
import type { BookingChoice } from "./normalize";

/**
 * Trip-detail actions: refresh the price of ONE specific trip (route + dates)
 * and list booking options. Each action has its own small credit cap and is
 * deduplicated per offer (double clicks, two tabs).
 */

const REFRESH_MAX_CREDITS = 2; // outbound search + return leg
const BOOKING_MAX_CREDITS = 3; // (cached) outbound + (cached) return + booking options

const inFlight = new Map<string, Promise<unknown>>();

function once<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = task().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

function queryFor(offer: CatalogueOffer, adults: number): RoundTripQuery {
  return { origins: [offer.origin], destinations: [offer.destinationCode], outboundDate: offer.departDate, returnDate: offer.returnDate, adults };
}

export type RefreshOutcome = {
  offer: CatalogueOffer;
  previousPriceCzk: number;
  /** Id of the refreshed offer (may differ when Google returns another airline/flight). */
  refreshedId: string;
  creditsUsed: number;
  cacheHits: number;
  complete: boolean;
  matchedSameFlight: boolean;
};

async function loadOffer(id: string): Promise<CatalogueOffer> {
  const state = await getCatalogueRepository().read();
  const offer = state.offers.find((o) => o.id === id);
  if (!offer) throw new SerpApiError("bad_request", "Nabídka už není v katalogu.");
  return withCurrentDisplay(offer);
}

export function refreshOfferPrice(id: string): Promise<RefreshOutcome> {
  return once(`refresh:${id}`, async () => {
    const client = getSerpApiClient();
    if (!client.isConfigured()) throw new SerpApiError("not_configured");
    const config = getSerpApiConfig();
    const offer = await loadOffer(id);
    const budget = new CreditBudget(REFRESH_MAX_CREDITS);

    const result = await searchRoundTrip(client, config, queryFor(offer, 1), {
      category: "interactive",
      manual: true,
      budget,
      resolveReturns: 1,
      prefer: { airline: offer.flight.airline, departureTime: offer.flight.departureTime || undefined },
    });

    const best = result.complete[0] ?? result.itineraries.sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0))[0];
    if (!best) throw new SerpApiError("bad_request", "Google Flights pro tento termín nenašel žádné lety.");

    const enriched = await enrichWeather(normalizeCurrency(best));
    const estimate = estimateTripTotalCost(enriched);
    const trip = { ...enriched, tripCostEstimate: estimate, totalTripEstimateCzk: estimate.totalEstimateCzk };
    const now = new Date();
    const { offerTtlHours } = getDiscoveryConfig();
    await getCatalogueRepository().update((state) => mergeItineraries(state, [trip], { now, source: "search", ttlHours: offerTtlHours }).state);

    const refreshed = offerFromItinerary(trip, { now, source: "search", ttlHours: offerTtlHours });
    const stored = (await getCatalogueRepository().read()).offers.find((o) => o.id === refreshed.id) ?? refreshed;
    return {
      offer: withCurrentDisplay(stored),
      previousPriceCzk: offer.priceCzk,
      refreshedId: refreshed.id,
      creditsUsed: result.credits,
      cacheHits: result.cacheHits,
      complete: trip.completeness === "complete",
      matchedSameFlight: refreshed.id === offer.id,
    };
  });
}

export function bookingOptionsFor(id: string): Promise<{ choices: BookingChoice[]; creditsUsed: number }> {
  return once(`booking:${id}`, async () => {
    const client = getSerpApiClient();
    if (!client.isConfigured()) throw new SerpApiError("not_configured");
    const config = getSerpApiConfig();
    const offer = await loadOffer(id);
    const budget = new CreditBudget(BOOKING_MAX_CREDITS);
    const common = { category: "interactive" as const, manual: true, budget };
    const q = queryFor(offer, 1);

    // Usually served from cache right after "Aktualizovat cenu".
    const trip = await searchRoundTrip(client, config, q, { ...common, resolveReturns: 1, prefer: { airline: offer.flight.airline, departureTime: offer.flight.departureTime || undefined } });
    const complete = trip.complete[0];
    const token = complete ? trip.bookingTokens.get(complete.id) : undefined;
    if (!token) return { choices: [], creditsUsed: trip.credits };
    const booking = await fetchBookingChoices(client, config, q, token, common);
    return { choices: booking.choices, creditsUsed: trip.credits + booking.credits };
  });
}
