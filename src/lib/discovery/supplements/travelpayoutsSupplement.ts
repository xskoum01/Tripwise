import { ORIGIN_AIRPORTS } from "@/lib/search/airports";
import type { ItineraryOption, OriginAirport } from "@/lib/search/types";
import { TravelpayoutsError, type TravelpayoutsPriceSource } from "@/lib/travelpayouts/client";
import type { TravelpayoutsConfig } from "@/lib/travelpayouts/config";
import { normalizeTravelpayoutsTicket, observationAgeHours } from "@/lib/travelpayouts/normalize";
import type { DiscoverySupplement, SupplementBatch } from "./types";

/**
 * Travelpayouts discovery profile (manual, bounded, zero credits).
 *
 * One `prices_for_dates` round-trip request per departure airport and month
 * (7 airports × 3 months = 21 requests, sequential, far below 600/min). Only
 * fresh observations with a known time are kept; per airport the cheapest
 * dates of as many different destinations as possible (diversity first), then
 * a hard cap. The benchmark (docs/qa/travelpayouts-2026-12-05) justified it:
 * 145 destinations within 72 h that the catalogue did not have.
 */

const LIMIT_PER_REQUEST = 1000;
const MIN_LEAD_DAYS = 2;
const MAX_NIGHTS = 21;
const PAUSE_MS = 250;
/** Errors that further requests cannot fix: a rejected token, an exhausted rate limit. */
const ABORTING_ERRORS = new Set(["auth", "rate_limit"]);

export function discoveryMonths(now: Date, count: number): string[] {
  const months: string[] = [];
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let i = 0; i < count; i += 1) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

/**
 * Diversity-first selection: every destination's cheapest date first (by
 * price), then second dates, … up to `perDestination`, capped at `limit`.
 */
export function selectDiverse(trips: ItineraryOption[], perDestination: number, limit: number): ItineraryOption[] {
  const byDestination = new Map<string, ItineraryOption[]>();
  for (const trip of [...trips].sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0))) {
    const list = byDestination.get(trip.destinationAirportCode) ?? [];
    if (list.length < perDestination && !list.some((t) => t.dates.depart === trip.dates.depart)) list.push(trip);
    byDestination.set(trip.destinationAirportCode, list);
  }
  const selected: ItineraryOption[] = [];
  for (let round = 0; round < perDestination && selected.length < limit; round += 1) {
    const layer = [...byDestination.values()].map((list) => list[round]).filter((t): t is ItineraryOption => Boolean(t));
    selected.push(...layer.sort((a, b) => (a.totalPrice ?? 0) - (b.totalPrice ?? 0)).slice(0, limit - selected.length));
  }
  return selected;
}

export class TravelpayoutsDiscoverySupplement implements DiscoverySupplement {
  readonly id = "travelpayouts" as const;
  readonly label = "Travelpayouts / Aviasales (mezipaměť)";

  constructor(
    private readonly source: TravelpayoutsPriceSource,
    private readonly config: Pick<TravelpayoutsConfig, "maxAgeHours" | "discovery">,
    private readonly options: { marker?: string; origins?: OriginAirport[]; sleep?: (ms: number) => Promise<void> } = {},
  ) {}

  async collect(now: Date): Promise<SupplementBatch> {
    const origins = this.options.origins ?? (ORIGIN_AIRPORTS.map((a) => a.code) as OriginAirport[]);
    const months = discoveryMonths(now, this.config.discovery.months);
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const earliest = new Date(now.getTime() + MIN_LEAD_DAYS * 86_400_000).toISOString().slice(0, 10);
    const batch: SupplementBatch = { itineraries: [], requests: 0, received: 0, stale: 0, errors: [] };

    let aborted = false;
    for (const origin of origins) {
      if (aborted) break;
      const fresh: ItineraryOption[] = [];
      for (const month of months) {
        if (batch.requests > 0) await sleep(PAUSE_MS);
        batch.requests += 1;
        try {
          const { tickets, currency } = await this.source.pricesForDates({ origin, departureAt: month, oneWay: false, direct: false, limit: LIMIT_PER_REQUEST });
          for (const ticket of tickets) {
            const trip = normalizeTravelpayoutsTicket(ticket, { requestedOrigin: origin, currency, now, marker: this.options.marker });
            if (!trip) continue;
            batch.received += 1;
            if (!trip.sourceDataAt || observationAgeHours(trip.sourceDataAt, now) > this.config.maxAgeHours) {
              batch.stale += 1;
              continue;
            }
            if (trip.dates.depart < earliest || trip.nights > MAX_NIGHTS) continue;
            fresh.push(trip);
          }
        } catch (error) {
          batch.errors.push(`${origin} ${month}: ${error instanceof Error ? error.message : "neznámá chyba"}`);
          if (error instanceof TravelpayoutsError && ABORTING_ERRORS.has(error.code)) {
            aborted = true;
            break;
          }
        }
      }
      batch.itineraries.push(...selectDiverse(fresh, this.config.discovery.perDestination, this.config.discovery.perOrigin));
    }
    return batch;
  }
}
