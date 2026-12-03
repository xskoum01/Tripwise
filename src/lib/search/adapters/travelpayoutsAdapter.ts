import type { ServerEnv } from "@/lib/config/env";
import { getDestinationProfile } from "@/lib/destinations/profiles";
import { AIRLINE_BY_IATA } from "../airlines";
import type { FlightSegment, ItineraryOption, OriginAirport, ProviderSearchResult, TravelSearchRequest } from "../types";
import { skippedProviderResult, type TravelSourceAdapter } from "./baseAdapter";

/**
 * Travelpayouts / Aviasales Data API — official, free API (requires a free
 * Travelpayouts account token). Returns CACHED cheapest round-trip prices
 * found by Aviasales users in the last ~48 hours, across many airlines
 * (Wizz Air, Smartwings, easyJet, Ryanair, legacy carriers …).
 *
 * Classification: indicative / cached — never "verified". Prices must be
 * checked at the airline. No scraping; one documented REST endpoint:
 *   GET https://api.travelpayouts.com/aviasales/v3/prices_for_dates
 */

const API_URL = "https://api.travelpayouts.com/aviasales/v3/prices_for_dates";
const REQUEST_TIMEOUT_MS = 7000;
const MAX_ORIGINS = 3;
const MAX_MONTHS = 2;
const LIMIT_PER_REQUEST = 30;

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
  RR: "Buzz",
  EC: "easyJet Europe",
  DS: "easyJet Switzerland",
};

export type TravelpayoutsTicket = {
  origin?: string;
  destination?: string;
  origin_airport?: string;
  destination_airport?: string;
  price?: number;
  airline?: string;
  flight_number?: string | number;
  departure_at?: string;
  return_at?: string;
  transfers?: number;
  return_transfers?: number;
  duration_to?: number;
  duration_back?: number;
  link?: string;
};

type TravelpayoutsResponse = { success?: boolean; data?: TravelpayoutsTicket[]; error?: string; currency?: string };

export function airlineNameFor(iata: string | undefined): string {
  if (!iata) return "Letecká společnost";
  return AIRLINE_BY_IATA.get(iata)?.name ?? EXTRA_AIRLINE_NAMES[iata] ?? iata;
}

function monthsInWindow(from: string, to: string): string[] {
  const months: string[] = [];
  const cursor = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00Z`);
  while (cursor <= end && months.length < MAX_MONTHS) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

function defaultWindow(): { from: string; to: string } {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 3);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 30);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

function nightsBetween(depart: string, ret: string): number {
  return Math.max(1, Math.round((new Date(`${ret}T00:00:00Z`).getTime() - new Date(`${depart}T00:00:00Z`).getTime()) / 86400000));
}

/** Pure normalization of one Data API ticket into the shared itinerary model. */
export function normalizeTravelpayoutsTicket(ticket: TravelpayoutsTicket, origin: OriginAirport, marker?: string): ItineraryOption | undefined {
  const destCode = ticket.destination_airport ?? ticket.destination;
  if (!destCode || !ticket.departure_at || !ticket.return_at || typeof ticket.price !== "number" || ticket.price <= 0) return undefined;

  const departDate = ticket.departure_at.slice(0, 10);
  const returnDate = ticket.return_at.slice(0, 10);
  const airline = airlineNameFor(ticket.airline);
  const flightNumber = ticket.flight_number !== undefined && ticket.airline ? `${ticket.airline}${ticket.flight_number}` : undefined;
  const direct = (ticket.transfers ?? 0) === 0 && (ticket.return_transfers ?? 0) === 0;
  const profile = getDestinationProfile(destCode);
  const originAirport = ticket.origin_airport ?? origin;

  const outbound: FlightSegment = {
    origin: originAirport,
    destination: destCode,
    departureDateTime: ticket.departure_at.slice(0, 19),
    arrivalDateTime: ticket.departure_at.slice(0, 19),
    carrierName: airline,
    flightNumber,
    durationMinutes: direct ? ticket.duration_to : undefined,
  };
  const inbound: FlightSegment = {
    origin: destCode,
    destination: originAirport,
    departureDateTime: ticket.return_at.slice(0, 19),
    arrivalDateTime: ticket.return_at.slice(0, 19),
    carrierName: airline,
    durationMinutes: direct ? ticket.duration_back : undefined,
  };

  let sourceUrl = "https://www.aviasales.com/";
  if (ticket.link) {
    const url = new URL(ticket.link, "https://www.aviasales.com");
    if (marker) url.searchParams.set("marker", marker);
    sourceUrl = url.toString();
  }

  return {
    id: `travelpayouts-${originAirport}-${destCode}-${departDate}-${returnDate}-${ticket.airline ?? "xx"}`,
    provider: "travelpayouts",
    source: "Aviasales",
    availabilityStatus: "indicative",
    priceStatus: "cached",
    sourceConfidence: "cached",
    linkType: "search",
    linkNote: "Cena z mezipaměti Aviasales (až ~48 h stará). Aktuální cenu a dostupnost ověř u aerolinky.",
    availabilityNote: "Orientační cena z mezipaměti Aviasales — nejde o garantovanou nabídku.",
    origin,
    destinationAirportCode: destCode,
    destination: profile.city,
    country: profile.country,
    destinationType: profile.categories.includes("sea") ? "sea" : profile.categories.includes("city") ? "cityBreak" : "any",
    destinationMode: profile.categories.includes("sea") ? "sea" : profile.categories.includes("city") ? "cityBreak" : "any",
    dates: { depart: departDate, return: returnDate },
    month: Number(departDate.slice(5, 7)),
    nights: nightsBetween(departDate, returnDate),
    totalPrice: Math.round(ticket.price),
    currency: "CZK",
    airline,
    sourceUrl,
    deepLink: sourceUrl,
    departureTime: ticket.departure_at.slice(11, 16),
    returnTime: ticket.return_at.slice(11, 16),
    baggageIncluded: ["backpack"],
    direct,
    weekendFit: 70,
    destinationValue: 70,
    reliability: 70,
    segments: [outbound, inbound],
    outboundSegments: [outbound],
    inboundSegments: [inbound],
    passengers: 1,
    isReturn: true,
    weatherConfidence: "unknown",
    warnings: ["Cena z mezipaměti Aviasales — může být neaktuální. Ověř ji u aerolinky."],
  };
}

export class TravelpayoutsAdapter implements TravelSourceAdapter {
  readonly name = "travelpayouts" as const;
  readonly mode = "indicative" as const;

  constructor(private readonly env: ServerEnv) {}

  isConfigured(): boolean {
    return Boolean(this.env.travelpayoutsToken);
  }

  private async fetchMonth(origin: OriginAirport, month: string, directOnly: boolean): Promise<TravelpayoutsTicket[]> {
    const params = new URLSearchParams({
      origin,
      departure_at: month,
      one_way: "false",
      direct: String(directOnly),
      sorting: "price",
      currency: "czk",
      limit: String(LIMIT_PER_REQUEST),
      page: "1",
    });
    const res = await fetch(`${API_URL}?${params.toString()}`, {
      headers: { "X-Access-Token": this.env.travelpayoutsToken ?? "", Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) throw new Error("Travelpayouts odmítl token (HTTP " + res.status + ").");
    if (res.status === 429) throw new Error("Travelpayouts: překročen limit požadavků (HTTP 429).");
    if (!res.ok) throw new Error(`Travelpayouts HTTP ${res.status}`);
    const body = (await res.json()) as TravelpayoutsResponse;
    if (body.success === false) throw new Error(body.error ?? "Travelpayouts vrátil chybu.");
    return body.data ?? [];
  }

  async searchTrips(request: TravelSearchRequest): Promise<ProviderSearchResult> {
    if (!this.isConfigured()) {
      return skippedProviderResult(this.name, "Travelpayouts (Aviasales) není nakonfigurovaný. Přidej TRAVELPAYOUTS_API_TOKEN do .env.local.");
    }

    const window = request.dateFrom && request.dateTo ? { from: request.dateFrom, to: request.dateTo } : defaultWindow();
    const months = monthsInWindow(window.from, window.to);
    const origins = request.origins.slice(0, MAX_ORIGINS);
    const jobs = origins.flatMap((origin) => months.map((month) => ({ origin, month })));
    const settled = await Promise.allSettled(jobs.map((job) => this.fetchMonth(job.origin, job.month, request.directOnly)));

    const results: ItineraryOption[] = [];
    const errors: string[] = [];
    settled.forEach((outcome, index) => {
      if (outcome.status === "rejected") {
        errors.push(outcome.reason instanceof Error ? outcome.reason.message : "neznámá chyba");
        return;
      }
      for (const ticket of outcome.value) {
        const trip = normalizeTravelpayoutsTicket(ticket, jobs[index].origin, this.env.travelpayoutsMarker);
        if (!trip) continue;
        if (trip.dates.depart < window.from || trip.dates.depart > window.to) continue;
        if (request.minNights !== undefined && trip.nights < request.minNights) continue;
        if (request.maxNights !== undefined && trip.nights > request.maxNights) continue;
        results.push(trip);
      }
    });

    const warnings = ["Ceny z mezipaměti Aviasales (Travelpayouts) jsou orientační a mohou být až ~48 h staré."];
    if (errors.length > 0) warnings.push(...[...new Set(errors)]);
    const allFailed = errors.length === jobs.length && jobs.length > 0;
    return {
      provider: this.name,
      status: allFailed ? "error" : "success",
      results,
      warnings,
      errorMessage: allFailed ? errors[0] : undefined,
      requestCount: jobs.length,
    };
  }
}
