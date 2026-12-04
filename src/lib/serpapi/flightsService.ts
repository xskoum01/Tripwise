import { directionSignature } from "@/lib/flights/itinerarySignature";
import { recommendedVariant } from "@/lib/flights/variantPolicy";
import type { ItineraryOption } from "@/lib/search/types";
import type { SerpApiClient, SerpApiSearchOptions } from "./client";
import type { SerpApiConfig } from "./config";
import { serpStopsParam } from "./searchParams";
import { flightOptions, flightOptionToItinerary, parseBookingOptions, type BookingChoice, type BookingResponse, type FlightOptionRaw, type FlightsResponse } from "./normalize";

/**
 * Google Flights round-trip resolution shared by the search adapter and the
 * trip-detail refresh: outbound options → (departure_token) return options →
 * (booking_token) booking options.
 */

export type RoundTripQuery = {
  origins: string[];
  destinations: string[];
  outboundDate: string;
  returnDate: string;
  adults: number;
  directOnly?: boolean;
  /** Max connections per direction (ignored when directOnly). */
  maxStops?: number;
  maxPricePerPerson?: number;
};

export type RoundTripResult = {
  itineraries: ItineraryOption[];
  /** Fully resolved itineraries (outbound + return): the recommended return per resolved outbound. */
  complete: ItineraryOption[];
  /**
   * Every complete combination Google returned for the resolved outbound
   * options (each with its own round-trip price) — the material for flight
   * variants and for matching an already known itinerary. No extra credits.
   */
  combinations: ItineraryOption[];
  credits: number;
  cacheHits: number;
  /** booking tokens by complete itinerary id (server-side only). */
  bookingTokens: Map<string, string>;
  priceInsights?: FlightsResponse["price_insights"];
};

function baseParams(q: RoundTripQuery): Record<string, string> {
  return {
    departure_id: q.origins.join(","),
    arrival_id: q.destinations.join(","),
    outbound_date: q.outboundDate,
    return_date: q.returnDate,
    type: "1",
    adults: String(Math.max(1, Math.min(9, q.adults))),
    ...serpStopsParam(q),
    ...(q.maxPricePerPerson ? { max_price: String(Math.round(q.maxPricePerPerson * Math.max(1, q.adults))) } : {}),
  };
}

export type ResolveOptions = SerpApiSearchOptions & {
  /** How many outbound options get their return leg resolved (1 credit each). */
  resolveReturns: number;
  /** Prefer resolving the outbound option that matches this (e.g. the offer the user opened). */
  prefer?: { airline?: string; departureTime?: string; outboundSignature?: string };
  maxOptions?: number;
};

/** Return options evaluated per resolved outbound (all of them are already in the one response). */
const MAX_RETURN_OPTIONS = 8;

const variantView = (trip: ItineraryOption) => ({ priceCzk: trip.totalPrice ?? 0, outbound: trip.outboundSegments ?? [], inbound: trip.inboundSegments ?? [] });

function score(option: FlightOptionRaw, prefer: ResolveOptions["prefer"], outboundSignatureOf: (option: FlightOptionRaw) => string | undefined): number {
  if (!prefer) return 0;
  const first = option.flights?.[0];
  let s = 0;
  if (prefer.outboundSignature && outboundSignatureOf(option) === prefer.outboundSignature) s += 10;
  if (prefer.airline && first?.airline && prefer.airline.toLowerCase().includes(first.airline.toLowerCase())) s += 2;
  if (prefer.departureTime && first?.departure_airport?.time?.endsWith(prefer.departureTime)) s += 3;
  return s;
}

export async function searchRoundTrip(client: SerpApiClient, config: SerpApiConfig, q: RoundTripQuery, options: ResolveOptions): Promise<RoundTripResult> {
  const params = baseParams(q);
  const ttl = config.cacheTtlMinutes.flights;
  const first = await client.search<FlightsResponse>({ engine: "google_flights", ...params }, { ...options, cacheTtlMinutes: ttl });
  let credits = first.charged;
  let cacheHits = first.fromCache ? 1 : 0;

  const ctx = {
    currency: config.currency,
    outboundDate: q.outboundDate,
    returnDate: q.returnDate,
    adults: q.adults,
    googleFlightsUrl: first.data.search_metadata?.google_flights_url,
    processedAt: first.data.search_metadata?.processed_at,
  };
  const outbound = flightOptions(first.data).slice(0, options.maxOptions ?? 8);
  const byOption = new Map<FlightOptionRaw, ItineraryOption>();
  for (const option of outbound) {
    const trip = flightOptionToItinerary(option, ctx);
    if (trip) byOption.set(option, trip);
  }

  const signatureOf = (option: FlightOptionRaw) => directionSignature(byOption.get(option)?.outboundSegments);
  const toResolve = [...outbound]
    .filter((o) => o.departure_token)
    .sort((a, b) => score(b, options.prefer, signatureOf) - score(a, options.prefer, signatureOf) || (a.price ?? 0) - (b.price ?? 0))
    .slice(0, options.resolveReturns);
  const complete: ItineraryOption[] = [];
  const combinations: ItineraryOption[] = [];
  const bookingTokens = new Map<string, string>();

  for (const option of toResolve) {
    if (options.budget && !options.budget.canSpend()) break;
    try {
      const ret = await client.search<FlightsResponse>({ engine: "google_flights", ...params, departure_token: option.departure_token! }, { ...options, cacheTtlMinutes: ttl });
      credits += ret.charged;
      cacheHits += ret.fromCache ? 1 : 0;
      // Every return option is a genuine round trip with its own price — evaluate
      // them all instead of taking the first (cheapest) one.
      const returnCtx = { ...ctx, googleFlightsUrl: ret.data.search_metadata?.google_flights_url ?? ctx.googleFlightsUrl };
      const trips: ItineraryOption[] = [];
      for (const returnOption of flightOptions(ret.data).slice(0, MAX_RETURN_OPTIONS)) {
        const trip = flightOptionToItinerary(option, returnCtx, returnOption);
        if (!trip || trip.completeness !== "complete") continue;
        trips.push(trip);
        if (returnOption.booking_token) bookingTokens.set(trip.id, returnOption.booking_token);
      }
      const chosen = recommendedVariant(trips, variantView, { directOnly: q.directOnly });
      combinations.push(...trips);
      if (!chosen) continue;
      byOption.set(option, chosen);
      complete.push(chosen);
    } catch (error) {
      // A failed return lookup leaves the option as outbound-only — never as complete.
      if (complete.length === 0 && error instanceof Error && "code" in error && (error as { code: string }).code === "budget_blocked") break;
    }
  }

  return { itineraries: [...byOption.values()], complete, combinations, credits, cacheHits, bookingTokens, priceInsights: first.data.price_insights };
}

export async function fetchBookingChoices(client: SerpApiClient, config: SerpApiConfig, q: RoundTripQuery, bookingToken: string, options: SerpApiSearchOptions): Promise<{ choices: BookingChoice[]; credits: number }> {
  const res = await client.search<BookingResponse>({ engine: "google_flights", ...baseParams(q), booking_token: bookingToken }, { ...options, cacheTtlMinutes: config.cacheTtlMinutes.booking });
  return { choices: parseBookingOptions(res.data), credits: res.charged };
}
