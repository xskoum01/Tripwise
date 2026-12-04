import type { DateWindow, EurotripLeg } from "@/lib/eurotrip/types";
import { addDays, daysBetween } from "@/lib/eurotrip/dates";
import type { CalendarResponse } from "./calendar";
import { CALENDAR_MAX_RANGE_DAYS } from "./calendar";
import type { SerpApiClient, SerpApiParams, SerpApiSearchOptions } from "./client";
import type { SerpApiConfig } from "./config";
import type { FlightsResponse } from "./normalize";
import { calendarOneWayToLegs, exploreOneWayToLegs, flightsOneWayToLegs, type OneWayExploreResponse } from "./oneWayNormalize";

/**
 * One-way SerpApi lookups for Eurotrip (server only). Every request goes
 * through the shared client: Tripwise cache, in-flight dedup, credit ledger,
 * global/daily/category limits and the per-action credit cap.
 *
 *   exploreOneWay  — Google Travel Explore, type=2: cheapest dated one-way
 *                    offers from one airport to a region (1 credit)
 *   calendarOneWay — Google Flights Calendar, type=2: price per departure day
 *                    for one route (1 credit) — used for the flight home
 *   flightsOneWay  — Google Flights, type=2: concrete flights for one route and
 *                    date (1 credit) — used only by "Aktualizovat cenu"
 */

/** Freebase id of Europe — the area Explore searches for Eurotrip stops. */
export const EUROPE_AREA_ID = "/m/02j9z";

export type OneWayFetch = { legs: EurotripLeg[]; charged: number; fromCache: boolean };

type Common = { adults?: number; now: Date; minDate: string };

/** Explore either one exact day (`outbound_date` — returned "Empty results" live for one-way, so Eurotrip uses months) or the cheapest day of a month (`month`, 1–12). */
export type ExploreWhen = { date: string } | { month: string /* YYYY-MM */ };

export function exploreOneWayParams(from: string, when: ExploreWhen, areaId = EUROPE_AREA_ID, adults = 1): SerpApiParams {
  return {
    engine: "google_travel_explore",
    departure_id: from,
    arrival_area_id: areaId,
    type: "2",
    adults: String(Math.max(1, Math.min(9, adults))),
    ...("date" in when ? { outbound_date: when.date } : { month: String(Number(when.month.slice(5, 7))) }),
  };
}

export function calendarOneWayParams(from: string, to: string, window: DateWindow, adults = 1): SerpApiParams {
  const end = daysBetween(window.from, window.to) > CALENDAR_MAX_RANGE_DAYS - 1 ? addDays(window.from, CALENDAR_MAX_RANGE_DAYS - 1) : window.to;
  return {
    engine: "google_flights_calendar",
    departure_id: from,
    arrival_id: to,
    type: "2",
    date_range_start: window.from,
    date_range_end: end,
    adults: String(Math.max(1, Math.min(9, adults))),
  };
}

export function flightsOneWayParams(from: string, to: string, date: string, adults = 1): SerpApiParams {
  return { engine: "google_flights", departure_id: from, arrival_id: to, outbound_date: date, type: "2", adults: String(Math.max(1, Math.min(9, adults))) };
}

export async function exploreOneWay(
  client: SerpApiClient,
  config: SerpApiConfig,
  q: Common & { from: string; when: ExploreWhen; areaId?: string; maxLegMinutes: number },
  options: SerpApiSearchOptions,
): Promise<OneWayFetch> {
  const adults = q.adults ?? 1;
  const res = await client.search<OneWayExploreResponse>(exploreOneWayParams(q.from, q.when, q.areaId, adults), { ...options, cacheTtlMinutes: config.cacheTtlMinutes.explore });
  const legs = exploreOneWayToLegs(res.data, { from: q.from, adults, currency: config.currency, now: q.now, minDate: q.minDate, maxLegMinutes: q.maxLegMinutes, minLeadDays: config.exploreMinLeadDays });
  return { legs, charged: res.charged, fromCache: res.fromCache };
}

export async function calendarOneWay(client: SerpApiClient, config: SerpApiConfig, q: Common & { from: string; to: string; window: DateWindow }, options: SerpApiSearchOptions): Promise<OneWayFetch> {
  const adults = q.adults ?? 1;
  const res = await client.search<CalendarResponse>(calendarOneWayParams(q.from, q.to, q.window, adults), { ...options, cacheTtlMinutes: config.cacheTtlMinutes.explore });
  const legs = calendarOneWayToLegs(res.data, { from: q.from, to: q.to, adults, currency: config.currency, now: q.now, minDate: q.minDate });
  return { legs, charged: res.charged, fromCache: res.fromCache };
}

export async function flightsOneWay(client: SerpApiClient, config: SerpApiConfig, q: { from: string; to: string; date: string; adults?: number; now: Date }, options: SerpApiSearchOptions): Promise<OneWayFetch> {
  const adults = q.adults ?? 1;
  const res = await client.search<FlightsResponse>(flightsOneWayParams(q.from, q.to, q.date, adults), { ...options, cacheTtlMinutes: config.cacheTtlMinutes.flights });
  const legs = flightsOneWayToLegs(res.data, { from: q.from, to: q.to, date: q.date, adults, currency: config.currency, now: q.now });
  return { legs, charged: res.charged, fromCache: res.fromCache };
}
