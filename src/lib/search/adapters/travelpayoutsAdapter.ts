import type { ServerEnv } from "@/lib/config/env";
import { TravelpayoutsClient, type TravelpayoutsPriceSource } from "@/lib/travelpayouts/client";
import { getTravelpayoutsConfig, type TravelpayoutsConfig } from "@/lib/travelpayouts/config";
import { normalizeTravelpayoutsTicket, observationAgeHours } from "@/lib/travelpayouts/normalize";
import type { ItineraryOption, OriginAirport, ProviderSearchResult, TravelSearchRequest } from "../types";
import { skippedProviderResult, type TravelSourceAdapter } from "./baseAdapter";

export { airlineNameFor, normalizeTravelpayoutsTicket } from "@/lib/travelpayouts/normalize";
export type { TravelpayoutsTicket } from "@/lib/travelpayouts/types";

/**
 * Travelpayouts / Aviasales Data API — official, free API (token of a free
 * Travelpayouts account). Returns CACHED prices that Aviasales users found in
 * the last days, across many airlines (Wizz Air, Smartwings, easyJet, Ryanair,
 * Pegasus …). Supplementary source: it runs only in the fallback chain, never
 * instead of SerpApi, and its prices are always indicative (price-only).
 *
 * One documented endpoint: GET /aviasales/v3/prices_for_dates (600 req/min).
 * Bounded per search: ≤ 3 origins × ≤ 2 months (× destinations when named).
 */

const MAX_ORIGINS = 3;
const MAX_MONTHS = 2;
const MAX_DESTINATIONS = 3;
const LIMIT_PER_REQUEST = 200;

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

function defaultWindow(now: Date): { from: string; to: string } {
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() + 3);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 30);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

type Job = { origin: OriginAirport; month: string; destination?: string };

export class TravelpayoutsAdapter implements TravelSourceAdapter {
  readonly name = "travelpayouts" as const;
  readonly mode = "indicative" as const;

  constructor(
    private readonly env: ServerEnv,
    private readonly deps: { source?: TravelpayoutsPriceSource; config?: Pick<TravelpayoutsConfig, "maxAgeHours">; now?: () => Date } = {},
  ) {}

  isConfigured(): boolean {
    return Boolean(this.env.travelpayoutsToken) || Boolean(this.deps.source);
  }

  private source(): TravelpayoutsPriceSource {
    return this.deps.source ?? new TravelpayoutsClient(this.env.travelpayoutsToken ?? "");
  }

  async searchTrips(request: TravelSearchRequest): Promise<ProviderSearchResult> {
    if (!this.isConfigured()) {
      return skippedProviderResult(this.name, "Travelpayouts (Aviasales) není nakonfigurovaný. Přidej TRAVELPAYOUTS_API_TOKEN do .env.local.");
    }
    const now = this.deps.now?.() ?? new Date();
    const config = this.deps.config ?? getTravelpayoutsConfig();
    const window = request.dateFrom && request.dateTo ? { from: request.dateFrom, to: request.dateTo } : defaultWindow(now);
    const months = monthsInWindow(window.from, window.to);
    const origins = request.origins.slice(0, MAX_ORIGINS);
    // A named destination is asked for directly; otherwise every destination of the origin.
    const destinations: Array<string | undefined> = request.destinationCodes?.length ? request.destinationCodes.slice(0, MAX_DESTINATIONS) : [undefined];
    const jobs: Job[] = origins.flatMap((origin) => months.flatMap((month) => destinations.map((destination) => ({ origin, month, destination }))));
    const source = this.source();
    const settled = await Promise.allSettled(
      jobs.map((job) => source.pricesForDates({ origin: job.origin, destination: job.destination, departureAt: job.month, oneWay: false, direct: request.directOnly, limit: LIMIT_PER_REQUEST })),
    );

    const results: ItineraryOption[] = [];
    const errors: string[] = [];
    let stale = 0;
    settled.forEach((outcome, index) => {
      if (outcome.status === "rejected") {
        errors.push(outcome.reason instanceof Error ? outcome.reason.message : "neznámá chyba");
        return;
      }
      for (const ticket of outcome.value.tickets) {
        const trip = normalizeTravelpayoutsTicket(ticket, { requestedOrigin: jobs[index].origin, currency: outcome.value.currency, now, marker: this.env.travelpayoutsMarker });
        if (!trip) continue;
        if (observationAgeHours(trip.sourceDataAt, now) > config.maxAgeHours && trip.sourceDataAt) {
          stale += 1;
          continue;
        }
        if (trip.dates.depart < window.from || trip.dates.depart > window.to) continue;
        if (request.minNights !== undefined && trip.nights < request.minNights) continue;
        if (request.maxNights !== undefined && trip.nights > request.maxNights) continue;
        results.push(trip);
      }
    });

    const warnings = ["Ceny z mezipaměti Aviasales (Travelpayouts) jsou orientační — zjistili je jiní uživatelé v posledních dnech."];
    if (stale > 0) warnings.push(`${stale} cen starších než ${config.maxAgeHours} h jsme vynechali.`);
    if (errors.length > 0) warnings.push(...new Set(errors));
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
