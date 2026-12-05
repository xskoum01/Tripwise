import { routeJob } from "@/lib/dateOptimizer/plan";
import { IgnavClient, IgnavError, type IgnavFareSource } from "@/lib/ignav/client";
import { isIgnavActive, type IgnavConfig } from "@/lib/ignav/config";
import { ignavCalendarToOptions, ignavItineraryToOption } from "@/lib/ignav/normalize";
import { exactDatesOf } from "@/lib/serpapi/searchParams";
import type { ItineraryOption, OriginAirport, ProviderSearchResult, TravelSearchRequest } from "../types";
import { skippedProviderResult, type TravelSourceAdapter } from "./baseAdapter";

/**
 * Ignav flight-fare API (https://ignav.com/docs): live exact searches with
 * complete itineraries plus a 31-day cheapest-dates calendar per request.
 * Fallback source only — it runs when SerpApi is unavailable or returned too
 * little, never instead of it — and only for interactive searches with a
 * specific destination (no Explore-style "anywhere" endpoint exists).
 *
 * Per search, bounded by IGNAV_MAX_REQUESTS_PER_SEARCH (default 3):
 *   1. flexible dates → one calendar request for the requested stay length
 *      (the same job the SerpApi Calendar optimiser would run),
 *   2. exact round-trip searches for the cheapest date, one per route.
 * Complete itineraries come from step 2 (provider "ignav"); the calendar's
 * other good dates stay separate price-only estimates ("ignav-calendar").
 */

const MAX_ORIGINS = 3;
const MAX_DESTINATIONS = 2;
const ITINERARIES_PER_ROUTE = 6;
const CALENDAR_OFFERS = 3;
/** Calendar dates priced above this multiple of the cheapest one are absurd multi-stop fares (seen live: 414 vs 51 004 CZK). */
const CALENDAR_OUTLIER_FACTOR = 3;

type Route = { origin: OriginAirport; destination: string };

function tripKey(trip: Pick<ItineraryOption, "origin" | "destinationAirportCode" | "dates">): string {
  return `${trip.origin}|${trip.destinationAirportCode}|${trip.dates.depart}|${trip.dates.return}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "neznámá chyba";
}

export class IgnavAdapter implements TravelSourceAdapter {
  readonly name = "ignav" as const;
  readonly mode = "indicative" as const;

  constructor(
    private readonly config: IgnavConfig,
    private readonly deps: { source?: IgnavFareSource; now?: () => Date } = {},
  ) {}

  isConfigured(): boolean {
    return isIgnavActive(this.config) || Boolean(this.deps.source);
  }

  private source(): IgnavFareSource {
    return this.deps.source ?? new IgnavClient(this.config.apiKey ?? "", { market: this.config.market, timeoutMs: this.config.timeoutMs });
  }

  async searchTrips(request: TravelSearchRequest): Promise<ProviderSearchResult> {
    if (!this.isConfigured()) return skippedProviderResult(this.name, "Ignav není zapnutý. Nastav IGNAV_API_KEY a IGNAV_ENABLED=true.");
    if (request.purpose === "discovery" || request.automated) return skippedProviderResult(this.name, "Ignav běží jen pro interaktivní hledání.");
    const destinations = (request.destinationCodes ?? []).slice(0, MAX_DESTINATIONS);
    if (destinations.length === 0) return skippedProviderResult(this.name, "Ignav potřebuje konkrétní destinaci.");

    const routes: Route[] = request.origins.slice(0, MAX_ORIGINS).flatMap((origin) => destinations.map((destination) => ({ origin, destination })));
    const adults = request.adults ?? 1;
    const maxStops = request.directOnly ? 0 : request.maxStops;
    const source = this.source();
    const warnings: string[] = [];
    let requests = 0;
    let calendar: ItineraryOption[] = [];

    // 1) Dates: exact from the request, otherwise the cheapest calendar date.
    let dates = exactDatesOf(request);
    if (!dates) {
      const job = routeJob(request, routes[0].origin, routes[0].destination, this.deps.now?.() ?? new Date());
      if (!job) return skippedProviderResult(this.name, "Termín je mimo rozsah kalendáře Ignav.");
      requests += 1;
      try {
        const body = await source.cheapestDates({ origin: job.origin, destination: job.destination, adults, maxStops, from: job.from, to: job.to, stayDays: job.nights });
        const priced = ignavCalendarToOptions(body, { adults, directOnly: maxStops === 0 });
        const cheapest = priced[0]?.totalPrice ?? 0;
        calendar = priced.filter((trip) => (trip.totalPrice ?? 0) <= cheapest * CALENDAR_OUTLIER_FACTOR);
      } catch (error) {
        return this.failure(error, requests, warnings);
      }
      const best = calendar[0];
      if (!best) return { provider: this.name, status: "success", results: [], warnings: [`Kalendář Ignav nenašel cenu pro ${job.nights} n. v období ${job.from} – ${job.to}.`], requestCount: requests };
      dates = { outbound: best.dates.depart, inbound: best.dates.return };
      warnings.push(`Nejlevnější termín na ${job.nights} n. podle kalendáře Ignav: ${dates.outbound} – ${dates.inbound}.`);
    }

    // 2) Exact searches for that date, one per route, within the request cap.
    const searched = routes.slice(0, Math.max(0, this.config.maxRequestsPerSearch - requests));
    requests += searched.length;
    const { outbound, inbound } = dates;
    const settled = await Promise.allSettled(searched.map((route) => source.roundTrip({ ...route, adults, maxStops, departureDate: outbound, returnDate: inbound })));
    const complete: ItineraryOption[] = [];
    const errors: string[] = [];
    for (const outcome of settled) {
      if (outcome.status === "rejected") {
        errors.push(errorText(outcome.reason));
        continue;
      }
      const trips = outcome.value.itineraries
        .map((it) => ignavItineraryToOption(it, { departDate: outbound, returnDate: inbound, adults, observedAt: outcome.value.observed_at }))
        .filter((trip): trip is ItineraryOption => Boolean(trip))
        .sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0));
      complete.push(...trips.slice(0, ITINERARIES_PER_ROUTE));
    }
    if (routes.length > searched.length) warnings.push(`Ignav prohledal ${searched.length} z ${routes.length} tras (limit ${this.config.maxRequestsPerSearch} dotazů na hledání).`);

    // Calendar dates that an exact search already answered are not repeated as estimates.
    const covered = new Set(complete.map(tripKey));
    const estimates = calendar.filter((trip) => !covered.has(tripKey(trip))).slice(0, CALENDAR_OFFERS);
    const results = [...complete, ...estimates];
    if (errors.length > 0) warnings.push(...new Set(errors));
    const allFailed = errors.length === searched.length && results.length === 0;
    return {
      provider: this.name,
      status: allFailed ? "error" : "success",
      results,
      warnings,
      errorMessage: allFailed ? errors[0] : undefined,
      requestCount: requests,
    };
  }

  private failure(error: unknown, requests: number, warnings: string[]): ProviderSearchResult {
    const message = errorText(error);
    const timeout = error instanceof IgnavError && error.code === "timeout";
    return { provider: this.name, status: timeout ? "timeout" : "error", results: [], warnings: [message, ...warnings], errorMessage: message, requestCount: requests };
  }
}
