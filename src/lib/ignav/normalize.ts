import { getDestinationProfile } from "@/lib/destinations/profiles";
import { buildGoogleFlightsUrl } from "@/lib/flights/googleFlights";
import { czechAirlineNames } from "@/lib/format/czech";
import { providerPrice } from "@/lib/pricing/providerPrice";
import { AIRPORT_BY_CODE } from "@/lib/search/airports";
import type { FlightSegment, ItineraryOption, OriginAirport } from "@/lib/search/types";
import type { IgnavCalendarResponse, IgnavItinerary, IgnavLeg, IgnavSegment } from "./types";

/**
 * Pure normalisation of Ignav responses into the shared itinerary model.
 *
 *  - Exact searches (`/fares/round-trip`) → "complete" itineraries: every
 *    segment with flight number and local times, as Ignav states them.
 *  - The calendar (`/fares/cheapest-dates`) → "price-only" estimates under a
 *    separate provider (`ignav-calendar`): no flights, times or carrier are
 *    invented, and the price is never presented as bookable.
 *  - Prices are Ignav's whole-party fares in the market currency; Tripwise keeps
 *    them per person (`totalPrice`) with the provider figure and passenger
 *    count in `originalPrice`.
 *  - `sourceDataAt` is Ignav's `observed_at` (when the search finished);
 *    unknown stays unknown.
 *  - Links: the Google Flights search for the route and dates (the one verified
 *    link builder). Ignav booking links are not used: in the benchmark they
 *    were Google redirect URLs with per-click tracking or bare homepages.
 */

const DAY_MS = 86_400_000;

function nightsBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

function modeFor(categories: string[]): ItineraryOption["destinationMode"] {
  if (categories.includes("sea")) return "sea";
  if (categories.includes("city")) return "cityBreak";
  return "any";
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function toSegment(s: IgnavSegment, legCarrier: string | undefined): FlightSegment | undefined {
  if (!s.departure_airport || !s.arrival_airport || !LOCAL_TIME.test(s.departure_time_local ?? "") || !LOCAL_TIME.test(s.arrival_time_local ?? "")) return undefined;
  const number = s.marketing_carrier_code && s.flight_number ? `${s.marketing_carrier_code} ${s.flight_number}` : undefined;
  return {
    origin: s.departure_airport,
    destination: s.arrival_airport,
    departureDateTime: s.departure_time_local.slice(0, 19).padEnd(19, ":00"),
    arrivalDateTime: s.arrival_time_local.slice(0, 19).padEnd(19, ":00"),
    carrierName: s.operating_carrier_name ?? legCarrier,
    flightNumber: number,
    durationMinutes: s.duration_minutes,
  };
}

function legSegments(leg: IgnavLeg | undefined): FlightSegment[] | undefined {
  if (!leg?.segments?.length) return undefined;
  const segments = leg.segments.map((s) => toSegment(s, leg.carrier));
  return segments.every((s): s is FlightSegment => Boolean(s)) ? segments : undefined;
}

/** Minutes between connecting flights of one leg (UTC timestamps; unknown → 0). */
function layoverMinutes(leg: IgnavLeg | undefined): number {
  const segments = leg?.segments ?? [];
  let total = 0;
  for (let i = 1; i < segments.length; i += 1) {
    const arrived = Date.parse(segments[i - 1].arrival_time_utc ?? "");
    const departs = Date.parse(segments[i].departure_time_utc ?? "");
    if (Number.isFinite(arrived) && Number.isFinite(departs) && departs > arrived) total += (departs - arrived) / 60_000;
  }
  return total;
}

function observedAt(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

export type IgnavItineraryContext = { departDate: string; returnDate: string; adults: number; observedAt: string | null };

/** One exact round-trip result → complete itinerary; undefined when a leg or the price is unusable. */
export function ignavItineraryToOption(it: IgnavItinerary, ctx: IgnavItineraryContext): ItineraryOption | undefined {
  const out = legSegments(it.outbound);
  const back = legSegments(it.inbound);
  const amount = it.price?.amount;
  if (!out || !back || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || !it.price.currency) return undefined;
  const origin = out[0].origin;
  if (!AIRPORT_BY_CODE.has(origin as OriginAirport)) return undefined;

  const destination = out[out.length - 1].destination;
  const profile = getDestinationProfile(destination);
  const mode = modeFor(profile.categories);
  const adults = Math.max(1, Math.round(ctx.adults));
  const currency = it.price.currency.toUpperCase();
  const live = it.price.status === "verified";
  const nights = nightsBetween(ctx.departDate, ctx.returnDate);
  const layover = layoverMinutes(it.outbound) + layoverMinutes(it.inbound);
  const carriers = [...new Set([it.outbound.carrier, it.inbound?.carrier].filter((c): c is string => Boolean(c)))];
  const numbers = [...out, ...back].map((s) => (s.flightNumber ?? "").replace(/\s+/g, "")).join("-");

  return {
    id: `ignav-${origin}-${destination}-${ctx.departDate}-${ctx.returnDate}-${numbers}`,
    provider: "ignav",
    source: "Ignav",
    availabilityStatus: "indicative",
    priceStatus: live ? "live" : "estimated",
    sourceConfidence: "cached",
    completeness: "complete",
    linkType: "search",
    linkNote: "Cena z vyhledávání Ignav v čase dotazu. Odkaz otevře Google Flights pro tuto trasu a termín — dostupnost a finální cenu ověř u aerolinky.",
    availabilityNote: "Cena z vyhledávání letů (Ignav) pro tuto kombinaci letů — nejde o potvrzení aerolinky.",
    origin: origin as OriginAirport,
    destinationAirportCode: destination,
    destination: profile.city,
    country: profile.country,
    destinationType: mode,
    destinationMode: mode,
    dates: { depart: ctx.departDate, return: ctx.returnDate },
    month: Number(ctx.departDate.slice(5, 7)),
    nights,
    totalPrice: Math.round(amount / adults),
    currency,
    originalPrice: providerPrice(amount, currency, adults),
    passengers: adults,
    airline: carriers.length > 0 ? czechAirlineNames(carriers.join(" + ")) : "Letecká společnost",
    sourceUrl: buildGoogleFlightsUrl({ tripType: "round-trip", origin, destination, departDate: ctx.departDate, returnDate: ctx.returnDate, adults }),
    departureTime: out[0].departureDateTime.slice(11, 16),
    returnTime: back[0].departureDateTime.slice(11, 16),
    direct: out.length === 1 && back.length === 1,
    stops: Math.max(out.length, back.length) - 1,
    flightDurationMinutes: it.outbound.duration_minutes,
    layoverHours: layover > 0 ? Math.round((layover / 60) * 10) / 10 : undefined,
    weekendFit: 70,
    destinationValue: 70,
    reliability: 80,
    segments: [...out, ...back],
    outboundSegments: out,
    inboundSegments: back,
    isReturn: true,
    weatherConfidence: "unknown",
    sourceDataAt: observedAt(ctx.observedAt),
    warnings: live ? [] : ["Ignav cenu této kombinace letů neověřil — ber ji jako orientační."],
  };
}

/**
 * Calendar prices → price-only estimates, cheapest first. Dates without a
 * price ("no_price") are skipped. `directOnly` only when the calendar was
 * queried with max_stops 0 — otherwise stops are unknown.
 */
export function ignavCalendarToOptions(body: IgnavCalendarResponse, ctx: { adults: number; directOnly?: boolean }): ItineraryOption[] {
  const origin = body.origin;
  if (!AIRPORT_BY_CODE.has(origin as OriginAirport)) return [];
  const profile = getDestinationProfile(body.destination);
  const mode = modeFor(profile.categories);
  const adults = Math.max(1, Math.round(ctx.adults));
  const sourceDataAt = observedAt(body.observed_at);
  const out: ItineraryOption[] = [];

  for (const entry of body.dates ?? []) {
    const depart = entry.departure_date;
    const ret = entry.return_date;
    const amount = entry.price?.amount;
    if (!depart || !ret || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || !entry.price?.currency) continue;
    const nights = nightsBetween(depart, ret);
    if (nights < 1) continue;
    const currency = entry.price.currency.toUpperCase();
    out.push({
      id: `ignav-calendar-${origin}-${body.destination}-${depart}-${ret}`,
      provider: "ignav-calendar",
      source: "Ignav",
      availabilityStatus: "indicative",
      priceStatus: "estimated",
      sourceConfidence: "cached",
      completeness: "price-only",
      linkType: "search",
      linkNote: "Orientační cena z cenového kalendáře Ignav. Konkrétní lety a aktuální cenu načteš v detailu výletu.",
      availabilityNote: "Orientační cena z cenového kalendáře Ignav — lety, časy ani dostupnost nejsou ověřené.",
      origin: origin as OriginAirport,
      destinationAirportCode: body.destination,
      destination: profile.city,
      country: profile.country,
      destinationType: mode,
      destinationMode: mode,
      dates: { depart, return: ret },
      month: Number(depart.slice(5, 7)),
      nights,
      totalPrice: Math.round(amount / adults),
      currency,
      originalPrice: providerPrice(amount, currency, adults),
      passengers: adults,
      airline: "Letecká společnost",
      sourceUrl: buildGoogleFlightsUrl({ tripType: "round-trip", origin, destination: body.destination, departDate: depart, returnDate: ret, adults }),
      departureTime: "",
      returnTime: "",
      direct: Boolean(ctx.directOnly),
      weekendFit: nights <= 3 ? 85 : 60,
      destinationValue: 70,
      reliability: 70,
      segments: [],
      outboundSegments: [],
      inboundSegments: [],
      isReturn: true,
      weatherConfidence: "unknown",
      sourceDataAt,
      warnings: ["Orientační cena z cenového kalendáře Ignav. Časy a čísla letů zatím neznáme."],
    });
  }
  return out.sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0));
}
