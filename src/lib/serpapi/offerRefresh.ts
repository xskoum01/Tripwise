import { mergeItineraries } from "@/lib/discovery/catalogue";
import { getDiscoveryConfig } from "@/lib/discovery/config";
import { withCurrentDisplay } from "@/lib/discovery/offerFactory";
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
import { directionSignature, itinerarySignature } from "@/lib/flights/itinerarySignature";
import { recommendedVariant } from "@/lib/flights/variantPolicy";
import type { ItineraryOption } from "@/lib/search/types";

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

/**
 * What "Aktualizovat cenu" did:
 *   confirmed     — the exact same flights were found; their price is updated.
 *   not-confirmed — the known flights were not among Google's results; the last
 *                   known price is kept and other flights are stored as variants.
 *   resolved      — the offer had no concrete flights yet (price-only /
 *                   outbound-only); a concrete itinerary was chosen. This is not
 *                   a refresh of an identified flight.
 */
export type RefreshStatus = "confirmed" | "not-confirmed" | "resolved";

export type RefreshOutcome = {
  status: RefreshStatus;
  offer: CatalogueOffer;
  previousPriceCzk: number;
  /** Id of the offer to show (differs only for "resolved"). */
  refreshedId: string;
  /** Other complete flight combinations stored as variants of this trip. */
  alternatives: number;
  creditsUsed: number;
  cacheHits: number;
  complete: boolean;
};

async function loadOffer(id: string): Promise<CatalogueOffer> {
  const state = await getCatalogueRepository().read();
  const offer = state.offers.find((o) => o.id === id);
  if (!offer) throw new SerpApiError("bad_request", "Nabídka už není v katalogu.");
  return withCurrentDisplay(offer);
}

const variantView = (trip: ItineraryOption) => ({ priceCzk: trip.totalPrice ?? 0, outbound: trip.outboundSegments ?? [], inbound: trip.inboundSegments ?? [] });

/**
 * Which of the returned combinations stands for `offer`, and whether that is a
 * confirmation of known flights or a first resolution. Pure — exported for tests.
 */
export function matchRefreshedItinerary(offer: CatalogueOffer, combinations: ItineraryOption[]): { status: RefreshStatus; chosen?: ItineraryOption } {
  const out = directionSignature(offer.flight.outbound);
  const back = directionSignature(offer.flight.inbound);
  if (out && back) {
    const same = combinations.find((trip) => directionSignature(trip.outboundSegments) === out && directionSignature(trip.inboundSegments) === back);
    return same ? { status: "confirmed", chosen: same } : { status: "not-confirmed" };
  }
  // Outbound known: keep it and choose its return; nothing known: choose the recommended trip.
  const pool = out ? combinations.filter((trip) => directionSignature(trip.outboundSegments) === out) : combinations;
  const chosen = recommendedVariant(pool, variantView);
  return chosen ? { status: "resolved", chosen } : { status: "not-confirmed" };
}

async function enrich(trip: ItineraryOption): Promise<ItineraryOption> {
  const enriched = await enrichWeather(normalizeCurrency(trip));
  const estimate = estimateTripTotalCost(enriched);
  return { ...enriched, tripCostEstimate: estimate, totalTripEstimateCzk: estimate.totalEstimateCzk };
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
      prefer: { airline: offer.flight.airline, departureTime: offer.flight.departureTime || undefined, outboundSignature: directionSignature(offer.flight.outbound) },
    });
    if (result.itineraries.length === 0) throw new SerpApiError("bad_request", "Google Flights pro tento termín nenašel žádné lety.");

    const match = matchRefreshedItinerary(offer, result.combinations);
    const now = new Date();
    const { offerTtlHours } = getDiscoveryConfig();
    // Every genuine combination is kept as a flight variant of this trip (same response, no extra credits).
    const trips = await Promise.all(result.combinations.map(enrich));
    if (trips.length > 0) await getCatalogueRepository().update((state) => mergeItineraries(state, trips, { now, source: "search", ttlHours: offerTtlHours }).state);

    const stored = (await getCatalogueRepository().read()).offers;
    const chosenSignature = match.chosen ? itinerarySignature(match.chosen.outboundSegments, match.chosen.inboundSegments) : undefined;
    const signatureOf = (o: CatalogueOffer) => itinerarySignature(o.flight.outbound, o.flight.inbound);
    // The stored offer holding exactly the chosen flights (normally this offer itself when confirmed).
    const sameTrip = (o: CatalogueOffer) => o.origin === offer.origin && o.destinationCode === offer.destinationCode && o.departDate === offer.departDate && o.returnDate === offer.returnDate;
    const holder = chosenSignature
      ? (stored.find((o) => o.id === offer.id && signatureOf(o) === chosenSignature) ?? stored.find((o) => sameTrip(o) && signatureOf(o) === chosenSignature))
      : undefined;
    // Not confirmed: the original offer stays as it was (last known price, old check time).
    const shown = holder ?? stored.find((o) => o.id === offer.id) ?? offer;
    return {
      status: match.status,
      offer: withCurrentDisplay(shown),
      previousPriceCzk: offer.priceCzk,
      refreshedId: shown.id,
      alternatives: Math.max(0, trips.length - (match.status === "not-confirmed" ? 0 : 1)),
      creditsUsed: result.credits,
      cacheHits: result.cacheHits,
      complete: shown.flight.completeness === "complete",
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
    const trip = await searchRoundTrip(client, config, q, {
      ...common,
      resolveReturns: 1,
      prefer: { airline: offer.flight.airline, departureTime: offer.flight.departureTime || undefined, outboundSignature: directionSignature(offer.flight.outbound) },
    });
    // Booking options only for the flights the user is looking at (or the resolved choice).
    const complete = matchRefreshedItinerary(offer, trip.combinations).chosen;
    const token = complete ? trip.bookingTokens.get(complete.id) : undefined;
    if (!token) return { choices: [], creditsUsed: trip.credits };
    const booking = await fetchBookingChoices(client, config, q, token, common);
    return { choices: booking.choices, creditsUsed: trip.credits + booking.credits };
  });
}
