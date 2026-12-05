import { providerPrice } from "@/lib/pricing/providerPrice";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { buildGoogleFlightsUrl } from "@/lib/flights/googleFlights";
import type { ItineraryOption, OriginAirport } from "@/lib/search/types";
import type { SerpApiClient, SerpApiParams, SerpApiSearchOptions } from "./client";
import { serpTimestampToIso } from "./normalize";
import { serpStopsParam } from "./searchParams";

/**
 * Google Flights Calendar (SerpApi engine `google_flights_calendar`): the
 * cheapest round-trip price per outbound date for a fixed trip length
 * (`round_trip_days`). Price-only — no times, flight numbers or airlines —
 * so results are normalised as indicative "price-only" offers.
 *
 * Docs: https://serpapi.com/google-flights-calendar-api
 */

export type CalendarPrice = { outbound_date?: string; return_date?: string; price?: number; low_price?: boolean };

export type CalendarResponse = {
  prices?: CalendarPrice[];
  search_metadata?: { processed_at?: string; google_flights_calendar_url?: string };
};

export type CalendarQuery = {
  origin: string;
  destination: string;
  /** Outbound date range (YYYY-MM-DD, inclusive). */
  from: string;
  to: string;
  nights: number;
  adults?: number;
  directOnly?: boolean;
  maxStops?: number;
};

/** Longest outbound range one Calendar request may ask for. */
export const CALENDAR_MAX_RANGE_DAYS = 31;

const DAY_MS = 86400000;

function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / DAY_MS);
}

/** SerpApi parameters for a round-trip Calendar query (range capped to 31 days). */
export function calendarParams(q: CalendarQuery): SerpApiParams {
  const to = daysBetween(q.from, q.to) > CALENDAR_MAX_RANGE_DAYS - 1 ? addDays(q.from, CALENDAR_MAX_RANGE_DAYS - 1) : q.to;
  return {
    engine: "google_flights_calendar",
    departure_id: q.origin,
    arrival_id: q.destination,
    type: "1",
    date_range_start: q.from,
    date_range_end: to,
    round_trip_days: String(Math.max(1, Math.min(30, Math.round(q.nights)))),
    adults: String(Math.max(1, Math.min(9, q.adults ?? 1))),
    ...serpStopsParam(q),
  };
}

function isPublicGoogleLink(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "www.google.com" && u.pathname.startsWith("/travel/");
  } catch {
    return false;
  }
}

/**
 * Calendar prices → price-only itineraries. Entries without a positive price
 * or a return date are skipped; nothing (times, airline, stops) is invented.
 */
export function calendarToItineraries(body: CalendarResponse, ctx: { origin: string; destination: string; currency: string; adults?: number; directOnly?: boolean }): ItineraryOption[] {
  const profile = getDestinationProfile(ctx.destination);
  const mode = profile.categories.includes("sea") ? "sea" : profile.categories.includes("city") ? "cityBreak" : "any";
  const link = isPublicGoogleLink(body.search_metadata?.google_flights_calendar_url) ? body.search_metadata?.google_flights_calendar_url : undefined;
  const adults = Math.max(1, ctx.adults ?? 1);
  const seen = new Set<string>();
  const out: ItineraryOption[] = [];

  for (const entry of body.prices ?? []) {
    const depart = entry.outbound_date;
    const ret = entry.return_date;
    if (!depart || !ret || !/^\d{4}-\d{2}-\d{2}$/.test(depart) || !/^\d{4}-\d{2}-\d{2}$/.test(ret)) continue;
    if (typeof entry.price !== "number" || !Number.isFinite(entry.price) || entry.price <= 0) continue;
    const nights = daysBetween(depart, ret);
    if (nights < 1) continue;
    const key = `${depart}|${ret}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const perPerson = Math.round(entry.price / adults);

    out.push({
      id: `serpapi-calendar-${ctx.origin}-${ctx.destination}-${depart}-${ret}`,
      provider: "serpapi-calendar",
      source: "Google Flights",
      availabilityStatus: "indicative",
      priceStatus: "cached",
      sourceConfidence: "cached",
      completeness: "price-only",
      linkType: "search",
      linkNote: "Orientační cena z cenového kalendáře Google Flights. Konkrétní lety a aktuální cenu načteš v detailu výletu.",
      availabilityNote: "Orientační cena z cenového kalendáře Google Flights — lety, časy ani dostupnost nejsou ověřené.",
      origin: ctx.origin as OriginAirport,
      destinationAirportCode: ctx.destination,
      destination: profile.city,
      country: profile.country,
      destinationType: mode,
      destinationMode: mode,
      dates: { depart, return: ret },
      month: Number(depart.slice(5, 7)),
      nights,
      totalPrice: perPerson,
      currency: ctx.currency,
      originalPrice: providerPrice(entry.price, ctx.currency, adults),
      passengers: adults,
      airline: "Letecká společnost",
      // The calendar link covers all dates; the search for this date pair is more precise.
      sourceUrl: buildGoogleFlightsUrl({ tripType: "round-trip", origin: ctx.origin, destination: ctx.destination, departDate: depart, returnDate: ret, adults }),
      deepLink: link,
      publicLinks: link ? { googleFlights: link } : undefined,
      departureTime: "",
      returnTime: "",
      // Queried with stops=1 (nonstop) only when direct flights were required.
      direct: Boolean(ctx.directOnly),
      weekendFit: nights <= 3 ? 85 : 60,
      destinationValue: 70,
      reliability: 70,
      segments: [],
      outboundSegments: [],
      inboundSegments: [],
      isReturn: true,
      weatherConfidence: "unknown",
      sourceDataAt: serpTimestampToIso(body.search_metadata?.processed_at),
      warnings: ["Orientační cena z cenového kalendáře Google Flights. Lety a časy zatím neznáme."],
    });
  }
  return out.sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0));
}

export type CalendarSearchResult = { itineraries: ItineraryOption[]; fromCache: boolean; charged: number; empty: boolean };

/** One Calendar request through the shared client (cache, ledger, credit cap). */
export async function searchCalendar(client: SerpApiClient, query: CalendarQuery, options: SerpApiSearchOptions & { currency: string }): Promise<CalendarSearchResult> {
  const { currency, ...searchOptions } = options;
  const res = await client.search<CalendarResponse>(calendarParams(query), searchOptions);
  return {
    itineraries: calendarToItineraries(res.data, { origin: query.origin, destination: query.destination, currency, adults: query.adults, directOnly: query.directOnly }),
    fromCache: res.fromCache,
    charged: res.charged,
    empty: res.empty,
  };
}
