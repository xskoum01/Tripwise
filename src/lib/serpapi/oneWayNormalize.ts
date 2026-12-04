import { providerPrice } from "@/lib/pricing/providerPrice";
import type { EurotripLeg } from "@/lib/eurotrip/types";
import { czechAirlineNames } from "@/lib/format/czech";
import type { CalendarResponse } from "./calendar";
import { filterImplausibleExplore } from "./exploreSanity";
import { flightOptions, serpTimestampToIso, toSegments, type ExploreDestination, type FlightsResponse } from "./normalize";

/**
 * Pure normalisation of one-way SerpApi responses (Google Travel Explore
 * `type=2`, Google Flights Calendar `type=2`, Google Flights `type=2`) into
 * Eurotrip legs. Only what the response contains is mapped — no times,
 * flight numbers or arrival dates are invented for price-only results.
 *
 * Prices from SerpApi are totals for the queried adults; legs carry the
 * per-person price and keep the original amount.
 */

export type OneWayExploreDestination = ExploreDestination & { gps_coordinates?: { latitude?: number; longitude?: number } };
export type OneWayExploreResponse = { destinations?: OneWayExploreDestination[]; search_metadata?: { processed_at?: string } };

export type OneWayContext = {
  from: string;
  adults: number;
  currency: string;
  now: Date;
  /** Earliest acceptable departure date (junk filter: departures too soon). */
  minDate: string;
  /** Longest acceptable journey; longer price-only legs are dropped as impractical. */
  maxLegMinutes: number;
  /** Explore sanity lead time (SERPAPI_EXPLORE_MIN_LEAD_DAYS). */
  minLeadDays?: number;
};

/** Per-person price sanity bounds (CZK) — anything outside is treated as provider junk. */
export const PLAUSIBLE_PRICE_CZK = { min: 150, max: 15000 } as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const IATA = /^[A-Z]{3}$/;

function perPerson(amount: number, adults: number): number {
  return Math.round(amount / Math.max(1, adults));
}

function plausible(priceCzk: number): boolean {
  return Number.isFinite(priceCzk) && priceCzk >= PLAUSIBLE_PRICE_CZK.min && priceCzk <= PLAUSIBLE_PRICE_CZK.max;
}

function coordsOf(dest: OneWayExploreDestination): EurotripLeg["toCoords"] {
  const lat = dest.gps_coordinates?.latitude;
  const lng = dest.gps_coordinates?.longitude;
  return typeof lat === "number" && typeof lng === "number" ? { lat, lng } : undefined;
}

/** Explore one-way: one cheapest dated offer per destination airport. */
export function exploreOneWayToLegs(body: OneWayExploreResponse, ctx: OneWayContext): EurotripLeg[] {
  const observedAt = serpTimestampToIso(body.search_metadata?.processed_at) ?? ctx.now.toISOString();
  const byAirport = new Map<string, EurotripLeg>();
  // Shared Explore junk filter (too-soon departures, prices far above the response median).
  const sane = filterImplausibleExplore(body.destinations ?? [], { now: ctx.now, minLeadDays: ctx.minLeadDays }).kept;
  for (const dest of sane) {
    const to = dest.destination_airport?.code?.toUpperCase();
    const date = dest.start_date;
    if (!to || !IATA.test(to) || to === ctx.from || !date || !ISO_DATE.test(date) || date < ctx.minDate) continue;
    if (typeof dest.flight_price !== "number" || dest.flight_price <= 0) continue;
    const priceCzk = perPerson(dest.flight_price, ctx.adults);
    if (!plausible(priceCzk)) continue;
    if (typeof dest.flight_duration === "number" && dest.flight_duration > ctx.maxLegMinutes) continue;

    const leg: EurotripLeg = {
      from: ctx.from,
      to,
      date,
      priceCzk,
      originalPrice: providerPrice(dest.flight_price, ctx.currency, ctx.adults),
      stops: typeof dest.number_of_stops === "number" ? dest.number_of_stops : undefined,
      durationMin: typeof dest.flight_duration === "number" ? dest.flight_duration : undefined,
      airline: dest.airline ? czechAirlineNames(dest.airline) : undefined,
      source: "google-explore",
      observedAt,
      completeness: "price-only",
      toCity: dest.destination_airport?.location ?? dest.name,
      toCountry: dest.country,
      toCoords: coordsOf(dest),
    };
    const existing = byAirport.get(to);
    if (!existing || leg.priceCzk < existing.priceCzk) byAirport.set(to, leg);
  }
  return [...byAirport.values()].sort((a, b) => a.priceCzk - b.priceCzk);
}

/** Calendar one-way: the cheapest price per departure date for one route. */
export function calendarOneWayToLegs(body: CalendarResponse, ctx: Omit<OneWayContext, "maxLegMinutes"> & { to: string }): EurotripLeg[] {
  const observedAt = serpTimestampToIso(body.search_metadata?.processed_at) ?? ctx.now.toISOString();
  const seen = new Set<string>();
  const legs: EurotripLeg[] = [];
  for (const entry of body.prices ?? []) {
    const date = entry.outbound_date;
    if (!date || !ISO_DATE.test(date) || date < ctx.minDate || seen.has(date)) continue;
    if (typeof entry.price !== "number" || entry.price <= 0) continue;
    const priceCzk = perPerson(entry.price, ctx.adults);
    if (!plausible(priceCzk)) continue;
    seen.add(date);
    legs.push({
      from: ctx.from,
      to: ctx.to,
      date,
      priceCzk,
      originalPrice: providerPrice(entry.price, ctx.currency, ctx.adults),
      source: "google-calendar",
      observedAt,
      completeness: "price-only",
    });
  }
  return legs.sort((a, b) => a.date.localeCompare(b.date));
}

/** Google Flights one-way: concrete flights (segments, times, flight numbers) for one route and date. */
export function flightsOneWayToLegs(body: FlightsResponse, ctx: { from: string; to: string; date: string; adults: number; currency: string; now: Date }): EurotripLeg[] {
  const observedAt = serpTimestampToIso(body.search_metadata?.processed_at) ?? ctx.now.toISOString();
  const legs: EurotripLeg[] = [];
  const arrivals = new Set(ctx.to.split(",").map((code) => code.trim().toUpperCase()));
  for (const option of flightOptions(body)) {
    const segments = toSegments(option.flights);
    if (segments.length === 0 || typeof option.price !== "number" || option.price <= 0) continue;
    const first = segments[0];
    const last = segments[segments.length - 1];
    // Only flights of exactly this route and departure date — never a neighbouring day.
    // `to` may list several arrival airports ("PRG,VIE,BRQ"): each leg keeps the airport it really lands at.
    if (first.origin !== ctx.from || !arrivals.has(last.destination) || first.departureDateTime.slice(0, 10) !== ctx.date) continue;
    const carriers = [...new Set(segments.map((s) => s.carrierName).filter((c): c is string => Boolean(c)))];
    legs.push({
      from: ctx.from,
      to: last.destination,
      date: ctx.date,
      arrivalDate: last.arrivalDateTime.slice(0, 10),
      priceCzk: perPerson(option.price, ctx.adults),
      originalPrice: providerPrice(option.price, ctx.currency, ctx.adults),
      stops: segments.length - 1,
      durationMin: typeof option.total_duration === "number" ? option.total_duration : undefined,
      airline: carriers.length > 0 ? czechAirlineNames(carriers.join(", ")) : undefined,
      source: "google-flights",
      observedAt,
      completeness: "complete",
      segments,
    });
  }
  return legs;
}
