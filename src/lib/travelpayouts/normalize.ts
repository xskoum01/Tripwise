import { getDestinationProfile } from "@/lib/destinations/profiles";
import { providerPrice } from "@/lib/pricing/providerPrice";
import { AIRPORT_BY_CODE } from "@/lib/search/airports";
import { AIRLINE_BY_IATA } from "@/lib/search/airlines";
import type { ItineraryOption, OriginAirport } from "@/lib/search/types";
import type { TravelpayoutsTicket } from "./types";

/**
 * Pure normalisation of Travelpayouts (Aviasales Data API) cached tickets into
 * the shared itinerary model. Rules (docs/TRAVELPAYOUTS.md):
 *
 *  - Only what the API states is kept. The Data API returns no segments, no
 *    arrival times, no return carrier and no baggage, so the itinerary is
 *    "price-only" (like Google Travel Explore): no flight segments are invented,
 *    the arrival is unknown, baggage is unknown.
 *  - Connections come from `transfers` / `return_transfers` only. A missing
 *    value is unknown — never "direct".
 *  - `airline` is the carrier of the first outbound flight; it is never copied
 *    to the return flight.
 *  - The actual departure airport (`origin_airport`) wins over the requested
 *    one; a ticket from an airport Tripwise does not serve is dropped.
 *  - The price is for one adult (every observed link encodes one passenger;
 *    the docs do not say otherwise) and stays in the response currency.
 *  - `sourceDataAt` is when Aviasales users found the price: `found_at` when
 *    the endpoint sends it, otherwise the `search_date` of the ticket link (day
 *    precision, start of that day — conservative). Unknown stays unknown.
 *  - Prices are cached, indicative observations — never live-verified.
 */

export const AVIASALES_HOME = "https://www.aviasales.com/";

/** Display names for carriers not in the Tripwise airline registry. */
const EXTRA_AIRLINE_NAMES: Record<string, string> = {
  OK: "Czech Airlines",
  LH: "Lufthansa",
  OS: "Austrian Airlines",
  LX: "SWISS",
  AF: "Air France",
  KL: "KLM",
  BA: "British Airways",
  IB: "Iberia",
  AZ: "ITA Airways",
  TP: "TAP Air Portugal",
  A3: "Aegean Airlines",
  LO: "LOT Polish Airlines",
  TK: "Turkish Airlines",
  SK: "SAS",
  AY: "Finnair",
  EI: "Aer Lingus",
  SN: "Brussels Airlines",
  JU: "Air Serbia",
  OU: "Croatia Airlines",
  RO: "TAROM",
  FB: "Bulgaria Air",
  W4: "Wizz Air Malta",
  W9: "Wizz Air UK",
  "5W": "Wizz Air Abu Dhabi",
  RK: "Ryanair UK",
  AL: "Malta Air",
  MW: "Malta Air",
  RR: "Buzz",
  LW: "Lauda Europe",
  EC: "easyJet Europe",
  DS: "easyJet Switzerland",
  PC: "Pegasus Airlines",
  VF: "AJet",
  XQ: "SunExpress",
  EW: "Eurowings",
  VY: "Vueling",
  DY: "Norwegian",
  D8: "Norwegian",
  V7: "Volotea",
  HV: "Transavia",
  G9: "Air Arabia",
  J2: "Azerbaijan Airlines",
  DE: "Condor",
};

export function airlineNameFor(iata: string | undefined): string {
  if (!iata) return "Letecká společnost";
  return AIRLINE_BY_IATA.get(iata)?.name ?? EXTRA_AIRLINE_NAMES[iata] ?? iata;
}

/** When the price was found, or undefined when the response does not say. */
export function ticketObservedAt(ticket: Pick<TravelpayoutsTicket, "found_at" | "link">, now: Date): string | undefined {
  const candidates: number[] = [];
  if (ticket.found_at) candidates.push(Date.parse(ticket.found_at));
  const m = /[?&]search_date=(\d{2})(\d{2})(\d{4})(?:&|$)/.exec(ticket.link ?? "");
  if (m) candidates.push(Date.parse(`${m[3]}-${m[2]}-${m[1]}T00:00:00Z`));
  const valid = candidates.filter((t) => Number.isFinite(t) && t <= now.getTime());
  return valid.length > 0 ? new Date(Math.min(...valid)).toISOString() : undefined;
}

/** Age of an observation in hours (Infinity when unknown). */
export function observationAgeHours(observedAt: string | undefined, now: Date): number {
  if (!observedAt) return Infinity;
  return (now.getTime() - Date.parse(observedAt)) / 3_600_000;
}

function nightsBetween(depart: string, ret: string): number {
  return Math.max(1, Math.round((Date.parse(`${ret}T00:00:00Z`) - Date.parse(`${depart}T00:00:00Z`)) / 86_400_000));
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const localTime = (iso: string) => (/T(\d{2}:\d{2})/.exec(iso)?.[1] ?? "");
const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}/.test(value);

/** Connections per direction: both directions stated → the larger; anything missing → unknown. */
export function stopsOf(ticket: Pick<TravelpayoutsTicket, "transfers" | "return_transfers">, oneWay: boolean): number | undefined {
  if (!isCount(ticket.transfers)) return undefined;
  if (oneWay) return ticket.transfers;
  return isCount(ticket.return_transfers) ? Math.max(ticket.transfers, ticket.return_transfers) : undefined;
}

/** Public Aviasales search page for the ticket; the marker is added only when one is configured. */
export function aviasalesLink(link: string | undefined, marker?: string): string {
  if (!link) return AVIASALES_HOME;
  try {
    const url = new URL(link, AVIASALES_HOME);
    if (url.hostname !== "www.aviasales.com") return AVIASALES_HOME;
    if (marker) url.searchParams.set("marker", marker);
    return url.toString();
  } catch {
    return AVIASALES_HOME;
  }
}

export type NormalizeContext = {
  /** The airport Tripwise asked for. */
  requestedOrigin: OriginAirport;
  /** Response currency (ISO, upper case). */
  currency: string;
  now: Date;
  marker?: string;
};

/** One round-trip ticket → price-only itinerary, or undefined when it is not a usable round trip. */
export function normalizeTravelpayoutsTicket(ticket: TravelpayoutsTicket, ctx: NormalizeContext): ItineraryOption | undefined {
  const destCode = ticket.destination_airport ?? ticket.destination;
  if (!destCode || !ticket.departure_at || !ticket.return_at || !isIsoDate(ticket.departure_at) || !isIsoDate(ticket.return_at)) return undefined;
  if (typeof ticket.price !== "number" || !Number.isFinite(ticket.price) || ticket.price <= 0) return undefined;

  const actualOrigin = ticket.origin_airport ?? ctx.requestedOrigin;
  if (!AIRPORT_BY_CODE.has(actualOrigin as OriginAirport)) return undefined;
  const origin = actualOrigin as OriginAirport;

  const departDate = ticket.departure_at.slice(0, 10);
  const returnDate = ticket.return_at.slice(0, 10);
  if (returnDate < departDate) return undefined;

  const profile = getDestinationProfile(destCode);
  const mode = profile.categories.includes("sea") ? "sea" : profile.categories.includes("city") ? "cityBreak" : "any";
  const stops = stopsOf(ticket, false);
  const nights = nightsBetween(departDate, returnDate);
  const sourceUrl = aviasalesLink(ticket.link, ctx.marker);
  const observed = ticketObservedAt(ticket, ctx.now);
  const warnings = ["Cena z mezipaměti Aviasales (Travelpayouts) — zjistili ji jiní uživatelé, může být neaktuální. Ověř ji u aerolinky."];
  if (origin !== ctx.requestedOrigin) warnings.push(`Odlet z letiště ${origin}, ne z ${ctx.requestedOrigin}.`);
  if (!observed) warnings.push("Kdy byla cena zjištěna, zdroj neuvádí.");

  return {
    id: `travelpayouts-${origin}-${destCode}-${departDate}-${returnDate}-${ticket.airline ?? "xx"}`,
    provider: "travelpayouts",
    source: "Aviasales",
    availabilityStatus: "indicative",
    priceStatus: "cached",
    sourceConfidence: "cached",
    completeness: "price-only",
    linkType: "search",
    linkNote: "Orientační cena z mezipaměti Aviasales (Travelpayouts). Aktuální cenu a dostupnost ověř u aerolinky.",
    availabilityNote: "Orientační cena z mezipaměti Aviasales — nejde o živě ověřenou nabídku. Časy příletu, zpáteční let a zavazadla zdroj neuvádí.",
    origin,
    destinationAirportCode: destCode,
    destination: profile.city,
    country: profile.country,
    destinationType: mode,
    destinationMode: mode,
    dates: { depart: departDate, return: returnDate },
    month: Number(departDate.slice(5, 7)),
    nights,
    totalPrice: Math.round(ticket.price),
    currency: ctx.currency,
    originalPrice: providerPrice(ticket.price, ctx.currency, 1),
    airline: airlineNameFor(ticket.airline),
    sourceUrl,
    deepLink: sourceUrl,
    // Local departure times are stated; arrivals are not, so no segments are built.
    departureTime: localTime(ticket.departure_at),
    returnTime: localTime(ticket.return_at),
    direct: stops === 0,
    stops,
    flightDurationMinutes: isCount(ticket.duration_to) && ticket.duration_to > 0 ? ticket.duration_to : undefined,
    // baggageIncluded deliberately omitted: the Data API does not say.
    weekendFit: nights <= 3 ? 85 : 60,
    destinationValue: 70,
    reliability: 60,
    segments: [],
    outboundSegments: [],
    inboundSegments: [],
    passengers: 1,
    isReturn: true,
    weatherConfidence: "unknown",
    sourceDataAt: observed,
    warnings,
  };
}
